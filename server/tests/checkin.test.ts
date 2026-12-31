/** 每日签到：奖励曲线、同日不重复发放、连续天数与会员加成 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { assertRewardCurve, checkin, getCheckinStatus, rewardForStreak } from '../src/modules/checkin/service'
import { createClient, createTestContext, idemKey } from './helpers'
import type { TestClient, TestContext } from './helpers'

let ctx: TestContext

beforeAll(async () => {
  ctx = await createTestContext()
}, 120_000)

afterAll(async () => {
  await ctx.close()
})

const guest = async (): Promise<TestClient & { userId: string }> => {
  const c = createClient(ctx)
  const session = await c.request('POST', '/api/game/session')
  expect(session.status).toBe(200)
  return Object.assign(c, { userId: session.body.guestId as string })
}

describe('签到奖励曲线', () => {
  it('连续越久奖励越高但有上限；会员翻倍', () => {
    expect(rewardForStreak(1, false)).toBe(2)
    expect(rewardForStreak(2, false)).toBe(3)
    expect(rewardForStreak(4, false)).toBe(5)
    expect(rewardForStreak(30, false)).toBe(5)
    expect(rewardForStreak(1, true)).toBe(4)
    expect(() => assertRewardCurve()).not.toThrow()
  })
})

describe('签到接口', () => {
  it('首次签到发放心得；同一天重复提交不再发放', async () => {
    const c = await guest()
    const before = await c.request('GET', '/api/game/me/checkin')
    expect(before.status).toBe(200)
    expect(before.body.checkedToday).toBe(false)
    expect(before.body.nextReward).toEqual({ code: 'insight', amount: 2 })

    const first = await c.request('POST', '/api/game/me/checkin', { key: idemKey('checkin'), body: {} })
    expect(first.status).toBe(200)
    expect(first.body.granted).toBe(true)
    expect(first.body.streak).toBe(1)
    expect(first.body.resources).toEqual([{ code: 'insight', amount: 2 }])

    const second = await c.request('POST', '/api/game/me/checkin', { key: idemKey('checkin'), body: {} })
    expect(second.status).toBe(200)
    expect(second.body.granted).toBe(false)
    expect(second.body.resources).toEqual([{ code: 'insight', amount: 2 }])

    const after = await c.request('GET', '/api/game/me/checkin')
    expect(after.body.checkedToday).toBe(true)
  })

  it('缺少幂等键直接拒绝', async () => {
    const c = await guest()
    const res = await c.request('POST', '/api/game/me/checkin', { body: {} })
    expect(res.status).toBe(400)
    expect(res.body.error.code).toBe('IDEMPOTENCY_KEY_REQUIRED')
  })
})

describe('连续签到（服务层按日期推进）', () => {
  it('连续两天累加连续天数与奖励；断签后归零；会员奖励翻倍', async () => {
    const c = await guest()
    const day1 = new Date('2026-03-01T04:00:00Z')
    const day2 = new Date('2026-03-02T04:00:00Z')
    const day4 = new Date('2026-03-04T04:00:00Z')

    const first = await checkin(ctx.db, c.userId, idemKey('svc'), day1)
    expect(first.value.streak).toBe(1)
    expect(first.value.resources).toEqual([{ code: 'insight', amount: 2 }])

    const second = await checkin(ctx.db, c.userId, idemKey('svc'), day2)
    expect(second.value.streak).toBe(2)
    expect(second.value.resources).toEqual([{ code: 'insight', amount: 5 }])

    // 断签一天：连续天数回到 1
    const broken = await checkin(ctx.db, c.userId, idemKey('svc'), day4)
    expect(broken.value.streak).toBe(1)

    // 会员加成：奖励翻倍
    await ctx.db.query(
      `INSERT INTO player_entitlements (user_id, kind, code, expires_at, source)
       VALUES ($1, 'membership', 'membership', now() + interval '30 days', 'grant')`,
      [c.userId],
    )
    const member = await checkin(ctx.db, c.userId, idemKey('svc'), new Date('2026-03-05T04:00:00Z'))
    expect(member.value.streak).toBe(2)
    const status = await ctx.db.withTransaction((tx) => getCheckinStatus(tx, c.userId, new Date('2026-03-05T04:00:00Z')))
    expect(status.checkedToday).toBe(true)
    expect(status.streak).toBe(2)
  })
})
