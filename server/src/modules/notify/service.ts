import type { Database, Queryable } from '../../database/client'
import { forUser } from '../../database/repositories/userScope'
import type { AppDeps } from '../../types'
import { maskEmail } from '../../utils/crypto'
import { writeAuditLog } from '../admin/audit'

/**
 * 章节更新邮件提醒（留存）。
 * 只有账号能订阅（游客没有邮箱）；邮件走既有邮件通道，订阅状态存在 users 上。
 */
export interface NotifyStatus {
  /** 游客不支持订阅（没有邮箱） */
  supported: boolean
  subscribed: boolean
  subscribedAt: string | null
  /** 脱敏邮箱，便于界面确认订阅的是哪个账号 */
  maskedEmail: string | null
}

export async function getNotifyStatus(tx: Queryable, userId: string): Promise<NotifyStatus> {
  const scope = forUser(tx, userId)
  const { rows } = await scope.query<{
    kind: string
    email: string | null
    notify_opt_in: boolean
    notify_subscribed_at: Date | string | null
  }>('SELECT kind, email, notify_opt_in, notify_subscribed_at FROM users WHERE id = $1')
  const row = rows[0]
  if (!row || row.kind !== 'account' || !row.email) {
    return { supported: false, subscribed: false, subscribedAt: null, maskedEmail: null }
  }
  return {
    supported: true,
    subscribed: row.notify_opt_in,
    subscribedAt: row.notify_subscribed_at ? new Date(row.notify_subscribed_at).toISOString() : null,
    maskedEmail: maskEmail(row.email),
  }
}

/** 订阅 / 退订：幂等（重复调用结果一致） */
export async function setNotifySubscription(
  db: Database,
  userId: string,
  subscribed: boolean,
): Promise<NotifyStatus> {
  return db.withTransaction(async (tx) => {
    const scope = forUser(tx, userId)
    await scope.query(
      `UPDATE users
       SET notify_opt_in = $2,
           notify_subscribed_at = CASE WHEN $2 THEN coalesce(notify_subscribed_at, now()) ELSE NULL END,
           updated_at = now()
       WHERE id = $1 AND kind = 'account'`,
      [subscribed],
    )
    return getNotifyStatus(tx, userId)
  })
}

export interface NotifyCampaignInput {
  chapterCode: string | null
  subject: string
  body: string
  actorUserId: string
}

export interface NotifyCampaignResult {
  campaignId: string
  recipients: number
  sent: number
  failed: number
}

const UNSUBSCRIBE_HINT = '——\n你收到这封邮件，是因为订阅了《枫国纪事》的章节更新提醒。可在「我的进度」页取消订阅。'

/**
 * 群发更新提醒：只发给「账号 + 有效 + 已订阅」的用户。
 * 逐个发送并在失败时继续（单个邮箱失败不影响其他人），结果写入 notify_campaigns 与审计日志。
 */
export async function sendNotifyCampaign(
  deps: AppDeps,
  input: NotifyCampaignInput,
): Promise<NotifyCampaignResult> {
  const { rows } = await deps.db.query<{ id: string; email: string }>(
    `SELECT id, email FROM users
     WHERE kind = 'account' AND status = 'active' AND notify_opt_in = true AND email IS NOT NULL
     ORDER BY created_at`,
  )

  let sent = 0
  let failed = 0
  for (const row of rows) {
    try {
      await deps.mailer.send({ to: row.email, subject: input.subject, text: `${input.body}\n\n${UNSUBSCRIBE_HINT}` })
      sent += 1
    } catch (err) {
      failed += 1
      // 只记用户 id，不记邮箱
      deps.logger.warn({ msg: 'notify mail failed', userId: row.id, err: err instanceof Error ? err.message : String(err) })
    }
  }

  const campaignId = await deps.db.withTransaction(async (tx) => {
    const inserted = await tx.query<{ id: string }>(
      `INSERT INTO notify_campaigns (chapter_code, subject, body, recipients, sent_count, failed_count, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [input.chapterCode, input.subject, input.body, rows.length, sent, failed, input.actorUserId],
    )
    const id = inserted.rows[0].id
    await writeAuditLog(tx, {
      actorUserId: input.actorUserId,
      action: 'create',
      entityType: 'notify_campaign',
      entityId: id,
      after: { chapterCode: input.chapterCode, recipients: rows.length, sent, failed },
    })
    return id
  })

  return { campaignId, recipients: rows.length, sent, failed }
}
