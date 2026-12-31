/** 商业化：商品目录 / 下单 / 沙盒模拟支付 / 付费墙 / 支付回调 / 兑换码 / 生产守卫 */
import { createHmac } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { loadConfig } from '../src/config'
import { seedTestProducts, TEST_CHAPTER } from './commerce.fixtures'
import { createClient, createRoleClient, createTestContext, errorCode, idemKey } from './helpers'
import type { TestClient, TestContext } from './helpers'

const WEBHOOK_SECRET = 'test-webhook-secret-0123456789'

let ctx: TestContext
let sandbox: TestContext
let webhook: TestContext

const PRODUCTS = [
  { code: 'support_small', kind: 'support' as const, priceCents: 500, status: 'published' as const },
  { code: 'chapter_ch1', kind: 'chapter' as const, priceCents: 1200, chapterCode: TEST_CHAPTER },
  { code: 'membership_monthly', kind: 'membership' as const, priceCents: 1800, durationDays: 30, status: 'draft' as const },
]

beforeAll(async () => {
  ctx = await createTestContext()
  sandbox = await createTestContext({ COMMERCE_SANDBOX: '1' })
  webhook = await createTestContext({ PAYMENT_PROVIDER: 'webhook', PAYMENT_WEBHOOK_SECRET: WEBHOOK_SECRET })
  for (const c of [ctx, sandbox, webhook]) {
    await c.db.withTransaction((tx) => seedTestProducts(tx, PRODUCTS))
  }
  // 退款测试需要可购买的会员商品（非沙盒上下文只能买已发布商品）
  await webhook.db.withTransaction((tx) =>
    seedTestProducts(tx, [
      { code: 'membership_30', kind: 'membership', priceCents: 1800, durationDays: 30 },
      { code: 'membership_90', kind: 'membership', priceCents: 4800, durationDays: 90 },
    ]),
  )
}, 180_000)

afterAll(async () => {
  await Promise.all([ctx.close(), sandbox.close(), webhook.close()])
})

const guest = async (c: TestContext): Promise<TestClient> => {
  const client = createClient(c)
  expect((await client.request('POST', '/api/game/session')).status).toBe(200)
  return client
}

const advanceBody = {
  chapterId: TEST_CHAPTER,
  chapterVersion: 1,
  nodeId: 'start',
  action: { type: 'continue' as const },
}

const sign = (raw: string, ts: string) =>
  createHmac('sha256', WEBHOOK_SECRET).update(`${ts}.${raw}`, 'utf8').digest('hex')

describe('商品目录与未接入支付时的降级', () => {
  it('目录匿名可读，只暴露已发布商品；未接入支付时下单明确拒绝', async () => {
    const anon = createClient(ctx)
    const catalog = await anon.request('GET', '/api/game/commerce/catalog')
    expect(catalog.status).toBe(200)
    expect(catalog.body.payment).toBe('none')
    expect(catalog.body.sandbox).toBe(false)
    expect(catalog.body.products.map((p: { code: string }) => p.code)).toEqual(['support_small', 'chapter_ch1'])

    const c = await guest(ctx)
    const order = await c.request('POST', '/api/game/me/orders', {
      key: idemKey('order'),
      body: { productCode: 'support_small' },
    })
    expect(order.status).toBe(503)
    expect(errorCode(order)).toBe('PAYMENT_UNAVAILABLE')

    const entitlements = await c.request('GET', '/api/game/me/entitlements')
    expect(entitlements.body).toEqual({ membership: null, chapters: [], supporter: false })
  })

  it('下单请求体不允许夹带价格或身份字段', async () => {
    const c = await guest(sandbox)
    const withPrice = await c.request('POST', '/api/game/me/orders', {
      key: idemKey('order'),
      body: { productCode: 'support_small', priceCents: 1 },
    })
    expect(withPrice.status).toBe(400)
    expect(errorCode(withPrice)).toBe('VALIDATION_FAILED')

    const withIdentity = await c.request('POST', '/api/game/me/orders', {
      key: idemKey('order'),
      body: { productCode: 'support_small', userId: 'x' },
    })
    expect(withIdentity.status).toBe(400)
    expect(errorCode(withIdentity)).toBe('VALIDATION_FAILED')
  })
})

describe('沙盒：下单 → 模拟支付 → 权益到账', () => {
  it('模拟支付发放权益，重复支付不重复发放；订单可查', async () => {
    const c = await guest(sandbox)
    const catalog = await c.request('GET', '/api/game/commerce/catalog')
    expect(catalog.body.sandbox).toBe(true)
    const draft = catalog.body.products.find((p: { code: string }) => p.code === 'membership_monthly')
    expect(draft.sandboxOnly).toBe(true)

    const orderKey = idemKey('order')
    const created = await c.request('POST', '/api/game/me/orders', {
      key: orderKey,
      body: { productCode: 'support_small' },
    })
    expect(created.status).toBe(201)
    expect(created.body.order.amountCents).toBe(500)
    expect(created.body.checkout.mode).toBe('sandbox')

    // 幂等：同键重放返回同一订单
    const replay = await c.request('POST', '/api/game/me/orders', {
      key: orderKey,
      body: { productCode: 'support_small' },
    })
    expect(replay.headers.get('x-idempotent-replay')).toBe('true')

    const paid = await c.request('POST', `/api/game/me/orders/${created.body.order.id}/mock-pay`, {
      key: idemKey('pay'),
      body: {},
    })
    expect(paid.status).toBe(200)
    expect(paid.body.alreadyPaid).toBe(false)
    expect(paid.body.entitlements.supporter).toBe(true)

    const again = await c.request('POST', `/api/game/me/orders/${created.body.order.id}/mock-pay`, {
      key: idemKey('pay'),
      body: {},
    })
    expect(again.body.alreadyPaid).toBe(true)

    const orders = await c.request('GET', '/api/game/me/orders')
    expect(orders.body.orders).toHaveLength(1)
    expect(orders.body.orders[0].status).toBe('paid')
  })

  it('非沙盒模式下模拟支付接口直接拒绝', async () => {
    const c = await guest(ctx)
    const res = await c.request('POST', '/api/game/me/orders/00000000-0000-4000-8000-000000000000/mock-pay', {
      key: idemKey('pay'),
      body: {},
    })
    expect(res.status).toBe(503)
    expect(errorCode(res)).toBe('PAYMENT_UNAVAILABLE')
  })
})

describe('付费墙：未解锁不能推进也不能读节点', () => {
  it('章节商品存在时：推进与读节点都被拒绝，章节列表标记 locked', async () => {
    const c = await guest(sandbox)

    const blocked = await c.request('POST', '/api/game/me/advance', { key: idemKey('adv'), body: advanceBody })
    expect(blocked.status).toBe(403)
    expect(errorCode(blocked)).toBe('PAYWALL_REQUIRED')
    expect(blocked.body.error.details.productCode).toBe('chapter_ch1')

    const nodes = await c.request('GET', `/api/game/chapters/${TEST_CHAPTER}/nodes`)
    expect(nodes.status).toBe(403)
    expect(errorCode(nodes)).toBe('PAYWALL_REQUIRED')

    const chapters = await c.request('GET', '/api/game/chapters')
    const chapter = chapters.body.find((x: { id: string }) => x.id === TEST_CHAPTER)
    expect(chapter.access).toEqual({ state: 'locked', productCode: 'chapter_ch1', priceCents: 1200, currency: 'CNY' })
  })

  it('单章解锁后可继续推进，列表变为 granted', async () => {
    const c = await guest(sandbox)
    const created = await c.request('POST', '/api/game/me/orders', {
      key: idemKey('order'),
      body: { productCode: 'chapter_ch1' },
    })
    await c.request('POST', `/api/game/me/orders/${created.body.order.id}/mock-pay`, { key: idemKey('pay'), body: {} })

    const ok = await c.request('POST', '/api/game/me/advance', { key: idemKey('adv'), body: advanceBody })
    expect(ok.status).toBe(200)
    expect(ok.body.node.id).toBe('mid')

    const chapters = await c.request('GET', '/api/game/chapters')
    const chapter = chapters.body.find((x: { id: string }) => x.id === TEST_CHAPTER)
    expect(chapter.access.state).toBe('granted')
  })

  it('会员可通行全部付费章节', async () => {
    const c = await guest(sandbox)
    const created = await c.request('POST', '/api/game/me/orders', {
      key: idemKey('order'),
      body: { productCode: 'membership_monthly' },
    })
    const paid = await c.request('POST', `/api/game/me/orders/${created.body.order.id}/mock-pay`, {
      key: idemKey('pay'),
      body: {},
    })
    expect(paid.body.entitlements.membership.active).toBe(true)
    expect(paid.body.entitlements.membership.expiresAt).toBeTruthy()

    const ok = await c.request('POST', '/api/game/me/advance', { key: idemKey('adv'), body: advanceBody })
    expect(ok.status).toBe(200)
  })

  it('没有章节商品的章节保持免费（向后兼容）', async () => {
    const c = await guest(ctx)
    // 非沙盒上下文里商品已发布，同样应当拦截；换成一个没有商品的章节则放行
    const chapters = await c.request('GET', '/api/game/chapters')
    const free = chapters.body.find((x: { id: string }) => x.id === 'ch2')
    expect(free.access.state).toBe('free')
  })
})

describe('支付回调：验签、金额校验与重放保护', () => {
  const post = (raw: string, ts: string, signature: string) =>
    createClient(webhook).request('POST', '/api/game/payments/webhook', {
      raw,
      headers: { 'x-payment-timestamp': ts, 'x-payment-signature': signature },
    })

  it('签名无效 / 时间戳超窗一律拒绝', async () => {
    const c = await guest(webhook)
    const created = await c.request('POST', '/api/game/me/orders', {
      key: idemKey('order'),
      body: { productCode: 'support_small' },
    })
    expect(created.body.checkout.mode).toBe('manual')

    const raw = JSON.stringify({
      eventId: 'evt-bad-signature',
      type: 'payment.succeeded',
      orderId: created.body.order.id,
      amountCents: 500,
      currency: 'CNY',
    })
    const ts = String(Math.floor(Date.now() / 1000))
    expect((await post(raw, ts, 'deadbeef')).status).toBe(401)

    const stale = String(Math.floor(Date.now() / 1000) - 3600)
    expect((await post(raw, stale, sign(raw, stale))).status).toBe(401)

    const entitlements = await c.request('GET', '/api/game/me/entitlements')
    expect(entitlements.body.supporter).toBe(false)
  })

  it('金额不一致拒绝入账；正确回调入账且重放不重复发放', async () => {
    const c = await guest(webhook)
    const created = await c.request('POST', '/api/game/me/orders', {
      key: idemKey('order'),
      body: { productCode: 'support_small' },
    })
    const orderId = created.body.order.id
    const ts = String(Math.floor(Date.now() / 1000))

    const tampered = JSON.stringify({
      eventId: 'evt-tampered',
      type: 'payment.succeeded',
      orderId,
      amountCents: 1,
      currency: 'CNY',
    })
    const mismatch = await post(tampered, ts, sign(tampered, ts))
    expect(mismatch.status).toBe(409)
    expect(errorCode(mismatch)).toBe('PAYMENT_AMOUNT_MISMATCH')

    const raw = JSON.stringify({
      eventId: 'evt-ok-1',
      type: 'payment.succeeded',
      orderId,
      amountCents: 500,
      currency: 'CNY',
      providerRef: 'wx-0001',
    })
    const settled = await post(raw, ts, sign(raw, ts))
    expect(settled.status).toBe(200)
    expect(settled.body.status).toBe('paid')

    const replay = await post(raw, ts, sign(raw, ts))
    expect(replay.status).toBe(200)
    expect(replay.body.replayed).toBe(true)

    // 发放流水：同一笔订单只有一条，重放不会重复发放
    const rows = await webhook.db.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM player_entitlement_grants WHERE order_id = $1',
      [orderId],
    )
    expect(rows.rows[0].n).toBe(1)

    const orders = await c.request('GET', '/api/game/me/orders')
    expect(orders.body.orders[0].status).toBe('paid')
  })

  it('重放同一 eventId 但换订单或换报文一律拒绝（不能借重放绕过金额校验）', async () => {
    const c = await guest(webhook)
    const first = await c.request('POST', '/api/game/me/orders', {
      key: idemKey('order'),
      body: { productCode: 'support_small' },
    })
    const second = await c.request('POST', '/api/game/me/orders', {
      key: idemKey('order'),
      body: { productCode: 'membership_30' },
    })
    const ts = String(Math.floor(Date.now() / 1000))

    const raw = JSON.stringify({
      eventId: 'evt-cross-order',
      type: 'payment.succeeded',
      orderId: first.body.order.id,
      amountCents: 500,
      currency: 'CNY',
    })
    expect((await post(raw, ts, sign(raw, ts))).status).toBe(200)

    // 同一 eventId 指向另一笔订单，且金额被改成 1 分
    const forged = JSON.stringify({
      eventId: 'evt-cross-order',
      type: 'payment.succeeded',
      orderId: second.body.order.id,
      amountCents: 1,
      currency: 'XYZ',
    })
    const rejected = await post(forged, ts, sign(forged, ts))
    expect(rejected.status).toBe(409)
    expect(errorCode(rejected)).toBe('IDEMPOTENCY_CONFLICT')

    const entitlements = await c.request('GET', '/api/game/me/entitlements')
    expect(entitlements.body.membership).toBeNull()
    expect(entitlements.body.supporter).toBe(true)
  })

  it('退款只回收该订单发放的权益：退新单不动历史时长，退旧单才清空', async () => {
    const c = await guest(webhook)
    const order30 = await c.request('POST', '/api/game/me/orders', {
      key: idemKey('order'),
      body: { productCode: 'membership_30' },
    })
    const order90 = await c.request('POST', '/api/game/me/orders', {
      key: idemKey('order'),
      body: { productCode: 'membership_90' },
    })
    const ts = String(Math.floor(Date.now() / 1000))
    const settle = async (eventId: string, orderId: string, amountCents: number) => {
      const raw = JSON.stringify({
        eventId,
        type: 'payment.succeeded',
        orderId,
        amountCents,
        currency: 'CNY',
      })
      const res = await post(raw, ts, sign(raw, ts))
      expect(res.status).toBe(200)
    }
    const refund = async (eventId: string, orderId: string) => {
      const raw = JSON.stringify({ eventId, type: 'payment.refunded', orderId })
      const res = await post(raw, ts, sign(raw, ts))
      expect(res.status).toBe(200)
    }

    await settle('evt-m30', order30.body.order.id, 1800)
    await settle('evt-m90', order90.body.order.id, 4800)
    const full = (await c.request('GET', '/api/game/me/entitlements')).body.membership
    expect(full.active).toBe(true)

    // 退掉后买的 90 天：先前 30 天必须保留
    await refund('evt-r90', order90.body.order.id)
    const afterRefundNew = (await c.request('GET', '/api/game/me/entitlements')).body.membership
    expect(afterRefundNew.active).toBe(true)
    const lost = new Date(full.expiresAt).getTime() - new Date(afterRefundNew.expiresAt).getTime()
    expect(Math.round(lost / 86_400_000)).toBe(90)

    // 再退掉最早的 30 天：会员权益整体消失
    await refund('evt-r30', order30.body.order.id)
    const afterRefundOld = (await c.request('GET', '/api/game/me/entitlements')).body.membership
    expect(afterRefundOld).toBeNull()
  })

  it('订单列表 limit 非整数不会 500', async () => {
    const c = await guest(webhook)
    const res = await c.request('GET', '/api/game/me/orders?limit=10.5')
    expect(res.status).toBe(200)
    expect(Array.isArray(res.body.orders)).toBe(true)
  })
})

describe('兑换码', () => {
  it('只有管理员能生成；用户可兑换、不可重复兑换、非法码被拒', async () => {
    const player = await guest(ctx)
    const forbidden = await player.request('POST', '/api/game/admin/redeem-codes', {
      body: { productCode: 'support_small', count: 1, maxUses: 2 },
    })
    expect(forbidden.status).toBe(403)

    const admin = await createRoleClient(ctx, 'admin')
    const created = await admin.request('POST', '/api/game/admin/redeem-codes', {
      body: { productCode: 'support_small', count: 2, maxUses: 2, note: '测试渠道' },
    })
    expect(created.status).toBe(201)
    expect(created.body.codes).toHaveLength(2)

    const [code] = created.body.codes as string[]
    const first = await player.request('POST', '/api/game/me/redeem', { key: idemKey('redeem'), body: { code } })
    expect(first.status).toBe(200)
    expect(first.body.entitlements.supporter).toBe(true)

    const twice = await player.request('POST', '/api/game/me/redeem', { key: idemKey('redeem'), body: { code } })
    expect(twice.status).toBe(409)
    expect(errorCode(twice)).toBe('REDEEM_CODE_USED')

    const other = await guest(ctx)
    const second = await other.request('POST', '/api/game/me/redeem', { key: idemKey('redeem'), body: { code } })
    expect(second.status).toBe(200)

    const third = await guest(ctx)
    const exhausted = await third.request('POST', '/api/game/me/redeem', { key: idemKey('redeem'), body: { code } })
    expect(exhausted.status).toBe(409)
    expect(errorCode(exhausted)).toBe('REDEEM_CODE_USED')

    const bogus = await third.request('POST', '/api/game/me/redeem', {
      key: idemKey('redeem'),
      body: { code: 'AAAA-BBBB-CCCC' },
    })
    expect(bogus.status).toBe(404)
    expect(errorCode(bogus)).toBe('REDEEM_CODE_INVALID')

    // 明文兑换码不落库：库里只有哈希
    const stored = await ctx.db.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM redeem_codes WHERE code_hash = $1',
      [code],
    )
    expect(stored.rows[0].n).toBe(0)
  })
})

describe('生产守卫', () => {
  const prodEnv = {
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://u:p@h:5432/db',
    DATABASE_SSL: 'require',
    MAIL_PROVIDER: 'webhook',
    MAIL_WEBHOOK_URL: 'https://mail.example.com/send',
    MAIL_WEBHOOK_TOKEN: 'token',
    IP_HASH_SALT: 'salt-1234567890',
  }

  it('生产环境禁止沙盒，webhook 必须配密钥', () => {
    expect(() => loadConfig({ ...prodEnv, COMMERCE_SANDBOX: '1' })).toThrow(/沙盒/)
    expect(() => loadConfig({ ...prodEnv, PAYMENT_PROVIDER: 'webhook' })).toThrow(/PAYMENT_WEBHOOK_SECRET/)
    expect(() => loadConfig({ ...prodEnv, PAYMENT_PROVIDER: 'webhook', PAYMENT_WEBHOOK_SECRET: WEBHOOK_SECRET })).not.toThrow()
  })
})
