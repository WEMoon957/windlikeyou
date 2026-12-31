/** 埋点上报与运营指标：匿名可写、身份字段拒绝、角色守卫、营收与漏斗口径 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { seedTestProducts } from './commerce.fixtures'
import { createClient, createRoleClient, createTestContext, errorCode } from './helpers'
import type { TestContext } from './helpers'

let ctx: TestContext
let disabled: TestContext

beforeAll(async () => {
  ctx = await createTestContext()
  disabled = await createTestContext({ TELEMETRY_ENABLED: '0' })
}, 120_000)

afterAll(async () => {
  await Promise.all([ctx.close(), disabled.close()])
})

const countEvents = (c: TestContext) =>
  c.db.query<{ n: number }>('SELECT count(*)::int AS n FROM telemetry_events').then((r) => r.rows[0].n)

describe('埋点上报', () => {
  it('匿名可写：落库带访客哈希、不带用户身份', async () => {
    const anon = createClient(ctx)
    const res = await anon.request('POST', '/api/game/telemetry', {
      body: {
        events: [
          { name: 'page_view', props: { path: '/game' } },
          { name: 'chapter_start', chapterId: 'ch1', props: { source: 'hall' } },
        ],
      },
    })
    expect(res.status).toBe(202)
    expect(res.body).toEqual({ accepted: 2, disabled: false })

    const rows = await ctx.db.query<{ visitor_hash: string; user_id: string | null; event_name: string }>(
      'SELECT visitor_hash, user_id, event_name FROM telemetry_events ORDER BY id',
    )
    expect(rows.rows.map((r) => r.event_name)).toEqual(['page_view', 'chapter_start'])
    expect(rows.rows[0].visitor_hash.length).toBeGreaterThan(8)
    expect(rows.rows[0].user_id).toBeNull()
  })

  it('带会话时关联到当前用户（身份由服务端注入）', async () => {
    const c = createClient(ctx)
    const session = await c.request('POST', '/api/game/session')
    await c.request('POST', '/api/game/telemetry', { body: { events: [{ name: 'checkin' }] } })
    const row = await ctx.db.query<{ user_id: string | null }>(
      'SELECT user_id FROM telemetry_events ORDER BY id DESC LIMIT 1',
    )
    expect(row.rows[0].user_id).toBe(session.body.guestId)
  })

  it('身份字段与非法负载一律拒绝', async () => {
    const anon = createClient(ctx)
    const withIdentity = await anon.request('POST', '/api/game/telemetry', {
      body: { events: [{ name: 'page_view', props: { guestId: 'x' } }] },
    })
    expect(withIdentity.status).toBe(400)
    expect(errorCode(withIdentity)).toBe('VALIDATION_FAILED')

    const badName = await anon.request('POST', '/api/game/telemetry', {
      body: { events: [{ name: 'Bad Name' }] },
    })
    expect(badName.status).toBe(400)

    const nested = await anon.request('POST', '/api/game/telemetry', {
      body: { events: [{ name: 'page_view', props: { nested: { a: 1 } } }] },
    })
    expect(nested.status).toBe(400)

    const tooMany = await anon.request('POST', '/api/game/telemetry', {
      body: { events: Array.from({ length: 51 }, () => ({ name: 'page_view' })) },
    })
    expect(tooMany.status).toBe(400)

    // 隐私红线：属性键名不得携带邮箱、手机号、令牌或身份字段
    for (const key of ['email', 'mail', 'phone', 'token', 'userId', 'guest_id']) {
      const leak = await anon.request('POST', '/api/game/telemetry', {
        body: { events: [{ name: 'page_view', props: { [key]: 'someone@example.com' } }] },
      })
      expect(leak.status).toBe(400)
    }

    const tooManyProps = await anon.request('POST', '/api/game/telemetry', {
      body: {
        events: [
          {
            name: 'page_view',
            props: Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`k${i}`, i])),
          },
        ],
      },
    })
    expect(tooManyProps.status).toBe(400)
  })

  it('关闭开关后接受但不落库', async () => {
    const anon = createClient(disabled)
    const res = await anon.request('POST', '/api/game/telemetry', { body: { events: [{ name: 'page_view' }] } })
    expect(res.status).toBe(202)
    expect(res.body).toEqual({ accepted: 0, disabled: true })
    expect(await countEvents(disabled)).toBe(0)
  })
})

describe('运营指标', () => {
  it('普通玩家与作者都不可读；管理员可读；漏斗、营收与留存口径正确', async () => {
    const player = createClient(ctx)
    await player.request('POST', '/api/game/session')
    const forbidden = await player.request('GET', '/api/game/admin/metrics')
    expect(forbidden.status).toBe(403)

    const author = await createRoleClient(ctx, 'author')
    expect((await author.request('GET', '/api/game/admin/metrics')).status).toBe(403)

    // 造数据：一次完整激活 + 一次支付成功
    const anon = createClient(ctx)
    await anon.request('POST', '/api/game/telemetry', {
      body: {
        events: [
          { name: 'page_view' },
          { name: 'chapter_start', chapterId: 'ch1' },
          { name: 'chapter_complete', chapterId: 'ch1' },
          { name: 'paywall_impression', chapterId: 'ch1' },
          { name: 'checkout_start', props: { productCode: 'support_small' } },
          { name: 'purchase_success', props: { productCode: 'support_small' } },
        ],
      },
    })

    await ctx.db.withTransaction((tx) =>
      seedTestProducts(tx, [{ code: 'support_small', kind: 'support', priceCents: 500 }]),
    )
    const { rows } = await ctx.db.query<{ id: string }>("INSERT INTO users (kind) VALUES ('guest') RETURNING id")
    await ctx.db.query(
      `INSERT INTO commerce_orders (user_id, product_code, product_kind, amount_cents, currency, status, provider, expires_at, paid_at)
       VALUES ($1, 'support_small', 'support', 500, 'CNY', 'paid', 'sandbox', now(), now())`,
      [rows[0].id],
    )
    await ctx.db.query(
      `INSERT INTO player_checkins (user_id, checkin_date, streak, reward_code, reward_amount)
       VALUES ($1, CURRENT_DATE, 3, 'insight', 4)`,
      [rows[0].id],
    )

    const admin = await createRoleClient(ctx, 'admin')
    const res = await admin.request('GET', '/api/game/admin/metrics?days=7')
    expect(res.status).toBe(200)
    expect(res.body.revenue).toMatchObject({ paidOrders: 1, grossCents: 500, currency: 'CNY' })
    expect(res.body.revenue.byProduct[0]).toMatchObject({ productCode: 'support_small', orders: 1, grossCents: 500 })
    expect(res.body.retention).toMatchObject({ checkins: 1, checkinUsers: 1, avgStreak: 3 })

    const activation = res.body.funnels.activation
    expect(activation.map((s: { event: string }) => s.event)).toEqual(['page_view', 'chapter_start', 'chapter_complete'])
    expect(activation[0].conversionFromPrevious).toBeNull()
    expect(activation[1].conversionFromPrevious).toBe(1)

    const payment = res.body.funnels.payment
    expect(payment[0].event).toBe('paywall_impression')
    expect(payment[3].event).toBe('purchase_success')
    expect(res.body.visitors.total).toBeGreaterThan(0)
  })
})

describe('留存队列、会员与渠道归因', () => {
  const round3 = (value: number): number => Math.round(value * 1000) / 1000
  const shanghaiDay = (date: Date): string =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date)
  const daysAgo = (days: number): Date => new Date(Date.now() - days * 86_400_000)
  const insertEvent = (
    visitor: string,
    name: string,
    agoDays: number,
    props: Record<string, unknown> = {},
  ): Promise<unknown> =>
    ctx.db.query(
      `INSERT INTO telemetry_events (visitor_hash, event_name, props, created_at)
       VALUES ($1, $2, $3::jsonb, now() - ($4::int * interval '1 day'))`,
      [visitor, name, JSON.stringify(props), agoDays],
    )
  const insertUser = async (): Promise<string> => {
    const { rows } = await ctx.db.query<{ id: string }>("INSERT INTO users (kind) VALUES ('guest') RETURNING id")
    return rows[0].id
  }

  it('无数据时分母为 0 的转化为 null，各聚合为空', async () => {
    const admin = await createRoleClient(disabled, 'admin')
    const res = await admin.request('GET', '/api/game/admin/metrics?days=7')
    expect(res.status).toBe(200)
    expect(res.body.conversion).toEqual({ paywallToCheckout: null, checkoutToPurchase: null, activationRate: null })
    expect(res.body.acquisition).toEqual([])
    expect(res.body.retention.cohorts).toEqual([])
    expect(res.body.retention.checkinStreak).toEqual({ '1': 0, '2-3': 0, '4-7': 0, '8+': 0 })
    expect(res.body.membership).toEqual({
      activeMembers: 0,
      newGrants: 0,
      renewals: 0,
      expiringIn7Days: 0,
      revokedGrants: 0,
      byProduct: [],
    })
  })

  it('队列留存：按首次出现日期分队列，d1/d3/d7 比例正确，日期未到为 null', async () => {
    // 队列（10 天前首次出现）：a1 在第 1/3/7 天回访，a3 仅第 3 天回访，a2 不再回访
    await insertEvent('cohort-a1', 'page_view', 10)
    await insertEvent('cohort-a1', 'page_view', 9)
    await insertEvent('cohort-a1', 'chapter_start', 7)
    await insertEvent('cohort-a1', 'page_view', 3)
    await insertEvent('cohort-a2', 'page_view', 10)
    await insertEvent('cohort-a3', 'page_view', 10)
    await insertEvent('cohort-a3', 'page_view', 7)
    // 老访客：回看窗口内（区间起点之前）已有记录，不计入区间内任何队列
    await insertEvent('cohort-old', 'page_view', 45)
    await insertEvent('cohort-old', 'page_view', 10)
    // 昨天的队列：d1 已到期（今天回访），d3/d7 还没到
    await insertEvent('cohort-young', 'page_view', 1)
    await insertEvent('cohort-young', 'page_view', 0)

    const admin = await createRoleClient(ctx, 'admin')
    const res = await admin.request('GET', '/api/game/admin/metrics?days=30')
    expect(res.status).toBe(200)
    const cohorts = res.body.retention.cohorts as Array<{
      date: string
      size: number
      d1: number | null
      d3: number | null
      d7: number | null
    }>

    const day10 = cohorts.find((c) => c.date === shanghaiDay(daysAgo(10)))
    expect(day10).toMatchObject({ size: 3, d1: 0.333, d3: 0.667, d7: 0.333 })

    const yesterday = cohorts.find((c) => c.date === shanghaiDay(daysAgo(1)))
    expect(yesterday).toMatchObject({ size: 1, d1: 1, d3: null, d7: null })

    // 今天刚出现的队列太年轻，d1/d3/d7 都应为 null
    const today = cohorts.find((c) => c.date === shanghaiDay(daysAgo(0)))
    expect(today).toBeDefined()
    expect(today?.d1).toBeNull()
    expect(today?.d3).toBeNull()
    expect(today?.d7).toBeNull()
  })

  it('签到连续天数分布：按用户取最大 streak 分桶', async () => {
    const s1 = await insertUser()
    const s2 = await insertUser()
    const s3 = await insertUser()
    await ctx.db.query(
      `INSERT INTO player_checkins (user_id, checkin_date, streak, reward_code, reward_amount)
       VALUES ($1, CURRENT_DATE, 1, 'insight', 1)`,
      [s1],
    )
    // 同一用户两条记录取最大 streak（7 → 4-7 桶）
    await ctx.db.query(
      `INSERT INTO player_checkins (user_id, checkin_date, streak, reward_code, reward_amount)
       VALUES ($1, CURRENT_DATE - 1, 5, 'insight', 1), ($1, CURRENT_DATE, 7, 'insight', 1)`,
      [s2],
    )
    await ctx.db.query(
      `INSERT INTO player_checkins (user_id, checkin_date, streak, reward_code, reward_amount)
       VALUES ($1, CURRENT_DATE, 10, 'insight', 1)`,
      [s3],
    )

    const admin = await createRoleClient(ctx, 'admin')
    const res = await admin.request('GET', '/api/game/admin/metrics?days=30')
    expect(res.status).toBe(200)
    expect(res.body.retention.checkinStreak).toEqual({ '1': 1, '2-3': 1, '4-7': 1, '8+': 1 })
  })

  it('会员指标：有效会员、续费、7 天内到期、退款作废与按商品聚合计数正确', async () => {
    await ctx.db.withTransaction((tx) =>
      seedTestProducts(tx, [
        { code: 'member_month', kind: 'membership', priceCents: 1000, durationDays: 30 },
        { code: 'member_year', kind: 'membership', priceCents: 9000, durationDays: 365 },
      ]),
    )
    const m1 = await insertUser()
    const m2 = await insertUser()
    const m3 = await insertUser()
    const m4 = await insertUser()
    const m5 = await insertUser()

    const order = async (userId: string, productCode: string): Promise<string> => {
      const { rows } = await ctx.db.query<{ id: string }>(
        `INSERT INTO commerce_orders (user_id, product_code, product_kind, amount_cents, currency, status, provider, expires_at, paid_at)
         VALUES ($1, $2, 'membership', 1000, 'CNY', 'paid', 'sandbox', now(), now())
         RETURNING id`,
        [userId, productCode],
      )
      return rows[0].id
    }
    const grant = (
      userId: string,
      orderId: string,
      days: number,
      grantedAgoDays: number,
      revoked = false,
    ): Promise<unknown> =>
      ctx.db.query(
        `INSERT INTO player_entitlement_grants (user_id, order_id, source, kind, code, days, granted_at, revoked_at)
         VALUES ($1, $2, 'order', 'membership', 'membership', $3,
                 now() - ($4::int * interval '1 day'), $5::timestamptz)`,
        [userId, orderId, days, grantedAgoDays, revoked ? new Date(Date.now() - 3_600_000).toISOString() : null],
      )
    const entitlement = (userId: string, expiresInDays: number): Promise<unknown> =>
      ctx.db.query(
        `INSERT INTO player_entitlements (user_id, kind, code, expires_at, source)
         VALUES ($1, 'membership', 'membership', now() + ($2::int * interval '1 day'), 'order')`,
        [userId, expiresInDays],
      )

    // m1：区间内两条发放（首购 + 续费），当前会员 200 天后到期
    const o1 = await order(m1, 'member_month')
    const o2 = await order(m1, 'member_year')
    await grant(m1, o1, 30, 2)
    await grant(m1, o2, 365, 1)
    await entitlement(m1, 200)

    // m2：区间内一条发放，3 天后到期（计入 expiringIn7Days）
    const o3 = await order(m2, 'member_month')
    await grant(m2, o3, 30, 1)
    await entitlement(m2, 3)

    // m3：区间内发放后被退款作废（revokedGrants），权益行已不存在
    const o4 = await order(m3, 'member_month')
    await grant(m3, o4, 30, 3, true)

    // m4：发放发生在区间外（不计入区间发放），但会员当前有效
    const o5 = await order(m4, 'member_year')
    await grant(m4, o5, 365, 40)
    await entitlement(m4, 30)

    // m5：会员已过期（不计入 activeMembers / expiringIn7Days）
    await entitlement(m5, -1)

    const admin = await createRoleClient(ctx, 'admin')
    const res = await admin.request('GET', '/api/game/admin/metrics?days=30')
    expect(res.status).toBe(200)
    expect(res.body.membership).toEqual({
      activeMembers: 3,
      newGrants: 3,
      renewals: 1,
      expiringIn7Days: 1,
      revokedGrants: 1,
      byProduct: [
        { productCode: 'member_month', grants: 3, days: 90 },
        { productCode: 'member_year', grants: 1, days: 365 },
      ],
    })
  })

  it('转化率基于漏斗访客数计算，与漏斗口径一致', async () => {
    const admin = await createRoleClient(ctx, 'admin')
    const res = await admin.request('GET', '/api/game/admin/metrics?days=7')
    expect(res.status).toBe(200)
    const activation = res.body.funnels.activation as Array<{ visitors: number }>
    const payment = res.body.funnels.payment as Array<{ visitors: number }>
    // 激活漏斗：page_view → chapter_start → chapter_complete
    // 付费漏斗：paywall_impression → paywall_click → checkout_start → purchase_success
    expect(res.body.conversion).toEqual({
      paywallToCheckout: round3(payment[2].visitors / payment[0].visitors),
      checkoutToPurchase: round3(payment[3].visitors / payment[2].visitors),
      activationRate: round3(activation[2].visitors / activation[0].visitors),
    })
    expect(res.body.conversion.paywallToCheckout).toBeGreaterThan(0)
    expect(res.body.conversion.checkoutToPurchase).toBeGreaterThan(0)
    expect(res.body.conversion.activationRate).toBeGreaterThan(0)
  })

  it('渠道归因：按 utm_source/utm_medium 分组，缺失归为 (direct)', async () => {
    await insertEvent('acq-v1', 'page_view', 0, { utm_source: 'wechat', utm_medium: 'social' })
    await insertEvent('acq-v1', 'paywall_impression', 0, { utm_source: 'wechat', utm_medium: 'social' })
    await insertEvent('acq-v1', 'purchase_success', 0, { utm_source: 'wechat', utm_medium: 'social' })
    await insertEvent('acq-v2', 'page_view', 0, { utm_source: 'wechat', utm_medium: 'social' })
    await insertEvent('acq-v3', 'page_view', 0, {})
    await insertEvent('acq-v3', 'paywall_impression', 0, {})

    const admin = await createRoleClient(ctx, 'admin')
    const res = await admin.request('GET', '/api/game/admin/metrics?days=7')
    expect(res.status).toBe(200)
    const rows = res.body.acquisition as Array<{
      source: string
      medium: string
      visitors: number
      paywallImpressions: number
      purchases: number
    }>

    const wechat = rows.find((r) => r.source === 'wechat' && r.medium === 'social')
    expect(wechat).toEqual({ source: 'wechat', medium: 'social', visitors: 2, paywallImpressions: 1, purchases: 1 })

    const direct = rows.find((r) => r.source === '(direct)')
    expect(direct).toBeDefined()
    expect(direct?.medium).toBe('(direct)')
    expect(direct?.visitors).toBeGreaterThanOrEqual(1)
    expect(direct?.paywallImpressions).toBeGreaterThanOrEqual(1)
  })
})
