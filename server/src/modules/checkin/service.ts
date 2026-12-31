import type { Database, Queryable } from '../../database/client'
import { forUser } from '../../database/repositories/userScope'
import { AppError } from '../../errors'
import { withIdempotency } from '../../middleware/idempotency'

export interface CheckinStatus {
  /** 自然日（Asia/Shanghai） */
  date: string
  checkedToday: boolean
  /** 连续签到天数；今天未签时为「截至昨天」的连续天数 */
  streak: number
  /** 今天签到可得的奖励 */
  nextReward: { code: string; amount: number }
  lastCheckinDate: string | null
}

export interface CheckinResult extends CheckinStatus {
  /** 本次调用是否真的发放了奖励（重复提交为 false） */
  granted: boolean
  resources: { code: string; amount: number }[]
}

export const CHECKIN_REWARD_CODE = 'insight'
const BASE_REWARD = 2
const MAX_STREAK_BONUS = 3

/** 连续签到越久奖励越高：2 / 3 / 4 / 5（封顶），会员期间翻倍 */
export const rewardForStreak = (streak: number, member: boolean): number =>
  (BASE_REWARD + Math.min(Math.max(streak, 1) - 1, MAX_STREAK_BONUS)) * (member ? 2 : 1)

/** 自然日按东八区计算：避免跨时区玩家在同一天里重复领取 */
export const shanghaiDate = (now: Date = new Date()): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(now)

const shiftDate = (date: string, days: number): string => {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

async function isMember(tx: Queryable, userId: string): Promise<boolean> {
  const scope = forUser(tx, userId)
  const { rows } = await scope.query<{ ok: number }>(
    `SELECT 1 AS ok FROM player_entitlements
     WHERE user_id = $1 AND kind = 'membership' AND (expires_at IS NULL OR expires_at > now())
     LIMIT 1`,
  )
  return rows.length > 0
}

async function lastCheckin(tx: Queryable, userId: string) {
  const scope = forUser(tx, userId)
  const { rows } = await scope.query<{ checkin_date: Date | string; streak: number }>(
    `SELECT checkin_date, streak FROM player_checkins
     WHERE user_id = $1 ORDER BY checkin_date DESC LIMIT 1`,
  )
  const row = rows[0]
  if (!row) return null
  const date = typeof row.checkin_date === 'string' ? row.checkin_date.slice(0, 10) : new Date(row.checkin_date).toISOString().slice(0, 10)
  return { date, streak: row.streak }
}

export async function getCheckinStatus(tx: Queryable, userId: string, now = new Date()): Promise<CheckinStatus> {
  const today = shanghaiDate(now)
  const last = await lastCheckin(tx, userId)
  const member = await isMember(tx, userId)
  const checkedToday = last?.date === today
  // 今天已签：连续天数就是今天这条；未签：只有昨天签过才延续
  const streak = checkedToday ? last!.streak : last?.date === shiftDate(today, -1) ? last.streak : 0
  const nextStreak = checkedToday ? streak : streak + 1
  return {
    date: today,
    checkedToday,
    streak,
    nextReward: { code: CHECKIN_REWARD_CODE, amount: rewardForStreak(nextStreak, member) },
    lastCheckinDate: last?.date ?? null,
  }
}

async function runCheckin(tx: Queryable, userId: string, now: Date): Promise<CheckinResult> {
  const today = shanghaiDate(now)
  const scope = forUser(tx, userId)
  const member = await isMember(tx, userId)
  const last = await lastCheckin(tx, userId)
  const checkedToday = last?.date === today
  const streak = checkedToday ? last!.streak : last?.date === shiftDate(today, -1) ? last!.streak + 1 : 1
  const amount = rewardForStreak(streak, member)

  let granted = false
  if (!checkedToday) {
    const inserted = await scope.query<{ id: string }>(
      `INSERT INTO player_checkins (user_id, checkin_date, streak, reward_code, reward_amount)
       VALUES ($1, $2::date, $3, $4, $5)
       ON CONFLICT (user_id, checkin_date) DO NOTHING
       RETURNING id`,
      [today, streak, CHECKIN_REWARD_CODE, amount],
    )
    if (inserted.rows.length > 0) {
      granted = true
      await scope.query(
        `INSERT INTO player_resources (user_id, code, amount, updated_at)
         VALUES ($1, $2, $3, now())
         ON CONFLICT (user_id, code) DO UPDATE SET amount = player_resources.amount + EXCLUDED.amount, updated_at = now()`,
        [CHECKIN_REWARD_CODE, amount],
      )
    }
  }

  const resources = await scope.query<{ code: string; amount: number }>(
    'SELECT code, amount FROM player_resources WHERE user_id = $1 ORDER BY code',
  )
  return {
    date: today,
    checkedToday: true,
    streak,
    nextReward: { code: CHECKIN_REWARD_CODE, amount },
    lastCheckinDate: today,
    granted,
    resources: resources.rows,
  }
}

/** 每日签到：同一自然日重复提交不会重复发放（唯一约束 + 幂等键双保险） */
export async function checkin(
  db: Database,
  userId: string,
  idempotencyKey: string,
  now = new Date(),
): Promise<{ replay: boolean; value: CheckinResult }> {
  return withIdempotency(db, {
    userId,
    key: idempotencyKey,
    endpoint: 'POST /api/game/me/checkin',
    request: { date: shanghaiDate(now) },
    handler: (tx) => runCheckin(tx, userId, now),
  })
}

/** 供测试与运维校验：奖励曲线必须单调不减且有上限 */
export function assertRewardCurve(): void {
  const values = [1, 2, 3, 4, 5, 6, 30].map((s) => rewardForStreak(s, false))
  for (let i = 1; i < values.length; i++) {
    if (values[i] < values[i - 1]) throw new AppError('INTERNAL', '签到奖励曲线出现倒退')
  }
  if (values[values.length - 1] > BASE_REWARD + MAX_STREAK_BONUS) {
    throw new AppError('INTERNAL', '签到奖励超出上限')
  }
}
