import { randomBytes } from 'node:crypto'
import type { Database, Queryable, TxHandle } from '../../database/client'
import { forUser } from '../../database/repositories/userScope'
import type { Config } from '../../config'
import { AppError } from '../../errors'
import { withIdempotency } from '../../middleware/idempotency'
import { sha256 } from '../../utils/crypto'
import {
  findChapterProductRow,
  findProductRow,
  findProductRowAnyStatus,
  hasChapterEntitlement,
  listEntitlementRows,
  listOrderRows,
  listProductRows,
  toProductView,
} from './repository'
import type { OrderRow, ProductKind, ProductRow, ProductView } from './repository'

export interface CatalogView {
  /** 沙盒模式：商品含未发布项，且开放模拟支付 */
  sandbox: boolean
  /** 支付渠道：none 表示尚未接入（下单会返回 PAYMENT_UNAVAILABLE） */
  payment: 'none' | 'webhook'
  products: ProductView[]
}

export interface EntitlementsView {
  /** null 表示从未开通会员 */
  membership: { active: boolean; expiresAt: string | null } | null
  chapters: string[]
  supporter: boolean
}

export interface OrderView {
  id: string
  productCode: string
  productTitle: string
  productKind: ProductKind
  amountCents: number
  currency: string
  status: 'created' | 'paid' | 'expired' | 'cancelled'
  provider: 'none' | 'sandbox' | 'webhook'
  createdAt: string
  expiresAt: string
  paidAt: string | null
}

export interface CheckoutInfo {
  /** sandbox：站内模拟支付；redirect：跳转收银台；manual：由运营线下收款后回调 */
  mode: 'sandbox' | 'redirect' | 'manual'
  payUrl: string | null
}

export interface CreateOrderResult {
  order: OrderView
  checkout: CheckoutInfo
}

export interface SettleResult {
  order: OrderView
  entitlements: EntitlementsView
  /** 订单此前已支付（重复回调 / 模拟支付重放） */
  alreadyPaid: boolean
}

export interface RedeemResult {
  productCode: string
  entitlements: EntitlementsView
}

const iso = (value: Date | string | null): string | null =>
  value === null ? null : new Date(value).toISOString()

const toOrderView = (row: OrderRow): OrderView => ({
  id: row.id,
  productCode: row.product_code,
  productTitle: row.product_title ?? row.product_code,
  productKind: row.product_kind,
  amountCents: row.amount_cents,
  currency: row.currency,
  status: row.status,
  provider: row.provider,
  createdAt: iso(row.created_at) as string,
  expiresAt: iso(row.expires_at) as string,
  paidAt: iso(row.paid_at),
})

export const isSandbox = (config: Config): boolean => config.COMMERCE_SANDBOX === '1'

/** 商品目录：公开只读 */
export async function getCatalog(db: Queryable, config: Config): Promise<CatalogView> {
  const sandbox = isSandbox(config)
  const rows = await listProductRows(db, sandbox)
  return {
    sandbox,
    payment: config.PAYMENT_PROVIDER,
    products: rows.map((row) => toProductView(row, sandbox)),
  }
}

export async function getEntitlements(tx: Queryable, userId: string): Promise<EntitlementsView> {
  const rows = await listEntitlementRows(tx, userId)
  const membershipRow = rows.find((r) => r.kind === 'membership')
  return {
    membership: membershipRow ? { active: true, expiresAt: iso(membershipRow.expires_at) } : null,
    chapters: rows.filter((r) => r.kind === 'chapter').map((r) => r.code),
    supporter: rows.some((r) => r.kind === 'supporter'),
  }
}

export async function listOrders(db: Database, userId: string, limit = 20): Promise<OrderView[]> {
  // LIMIT 必须是整数：非整数会直接让数据库报错
  const safeLimit = Math.min(Math.max(Math.trunc(Number.isFinite(limit) ? limit : 20) || 20, 1), 50)
  const rows = await listOrderRows(db, userId, safeLimit)
  return rows.map(toOrderView)
}

/**
 * 章节访问权：没有章节商品 = 免费；否则要求单章权益或有效会员。
 * 供推进、节点读取与章节列表共用，保证「看到的」和「能玩的」是同一套判定。
 */
export async function chapterAccess(
  tx: Queryable,
  userId: string | null,
  chapterCode: string,
  sandbox: boolean,
): Promise<{ state: 'free' | 'granted' | 'locked'; product: ProductRow | null }> {
  const product = await findChapterProductRow(tx, chapterCode, sandbox)
  if (!product) return { state: 'free', product: null }
  if (!userId) return { state: 'locked', product }
  const granted = await hasChapterEntitlement(tx, userId, chapterCode)
  return { state: granted ? 'granted' : 'locked', product }
}

/** 推进与读节点前的门禁：未解锁直接拒绝，绝不静默放行 */
export async function assertChapterAccess(
  tx: Queryable,
  userId: string,
  chapterCode: string,
  sandbox: boolean,
): Promise<void> {
  const access = await chapterAccess(tx, userId, chapterCode, sandbox)
  if (access.state !== 'locked') return
  throw new AppError('PAYWALL_REQUIRED', '该章节需要解锁后才能继续', {
    chapterId: chapterCode,
    productCode: access.product?.code ?? null,
    priceCents: access.product?.price_cents ?? null,
    currency: access.product?.currency ?? null,
  })
}

/**
 * 发放权益：订单支付与兑换码共用。
 *
 * 先写「发放流水」（一笔订单一条，幂等），再按剩余有效流水重算权益行。
 * 会员时长按流水顺序顺延：从「当前到期时间与本次发放时间中较晚者」起加，
 * 因此续费不会覆盖更长的剩余时长，退款也只需要作废对应流水后重算。
 */
async function grantProduct(
  tx: TxHandle,
  userId: string,
  product: ProductRow,
  source: 'order' | 'redeem',
  orderId: string | null,
): Promise<void> {
  const scope = forUser(tx, userId)
  const kind = product.kind === 'membership' ? 'membership' : product.kind === 'chapter' ? 'chapter' : 'supporter'
  const code = kind === 'chapter' ? (product.chapter_code as string) : kind === 'membership' ? 'membership' : 'supporter'

  await scope.query(
    `INSERT INTO player_entitlement_grants (user_id, order_id, source, kind, code, days)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (order_id) WHERE order_id IS NOT NULL DO NOTHING`,
    [orderId, source, kind, code, product.duration_days ?? null],
  )

  if (kind === 'membership') {
    await recomputeMembership(tx, userId)
    return
  }
  await recomputeEntitlement(tx, userId, kind, code)
}

/** 按剩余有效流水重算会员到期时间；没有有效流水就删除会员权益 */
async function recomputeMembership(tx: TxHandle, userId: string): Promise<void> {
  const scope = forUser(tx, userId)
  const { rows } = await scope.query<{ granted_at: Date | string; days: number | null }>(
    `SELECT granted_at, days FROM player_entitlement_grants
     WHERE user_id = $1 AND kind = 'membership' AND revoked_at IS NULL
     ORDER BY granted_at, id`,
  )
  if (rows.length === 0) {
    await scope.query("DELETE FROM player_entitlements WHERE user_id = $1 AND kind = 'membership'")
    return
  }
  let expires = 0
  for (const row of rows) {
    const granted = new Date(row.granted_at).getTime()
    expires = Math.max(expires, granted) + (row.days ?? 0) * 86_400_000
  }
  await scope.query(
    `INSERT INTO player_entitlements (user_id, kind, code, expires_at, source)
     VALUES ($1, 'membership', 'membership', $2::timestamptz, 'order')
     ON CONFLICT (user_id, kind, code) DO UPDATE SET expires_at = EXCLUDED.expires_at, updated_at = now()`,
    [new Date(expires).toISOString()],
  )
}

/** 单章 / 支持者权益：还有有效流水就保留，没有就删除 */
async function recomputeEntitlement(
  tx: TxHandle,
  userId: string,
  kind: 'chapter' | 'supporter',
  code: string,
): Promise<void> {
  const scope = forUser(tx, userId)
  const { rows } = await scope.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM player_entitlement_grants
     WHERE user_id = $1 AND kind = $2 AND code = $3 AND revoked_at IS NULL`,
    [kind, code],
  )
  if ((rows[0]?.n ?? 0) === 0) {
    await scope.query('DELETE FROM player_entitlements WHERE user_id = $1 AND kind = $2 AND code = $3', [kind, code])
    return
  }
  await scope.query(
    `INSERT INTO player_entitlements (user_id, kind, code, source) VALUES ($1, $2, $3, 'order')
     ON CONFLICT (user_id, kind, code) DO NOTHING`,
    [kind, code],
  )
}

/** 退款：作废该订单的发放流水，并重算它影响到的权益（不影响其他订单发放的部分） */
async function revokeOrderGrants(tx: TxHandle, userId: string, orderId: string): Promise<void> {
  const scope = forUser(tx, userId)
  const { rows } = await scope.query<{ kind: string; code: string }>(
    `UPDATE player_entitlement_grants SET revoked_at = now()
     WHERE user_id = $1 AND order_id = $2 AND revoked_at IS NULL
     RETURNING kind, code`,
    [orderId],
  )
  for (const row of rows) {
    if (row.kind === 'membership') await recomputeMembership(tx, userId)
    else await recomputeEntitlement(tx, userId, row.kind as 'chapter' | 'supporter', row.code)
  }
}

function checkoutInfo(config: Config, order: OrderRow): CheckoutInfo {
  if (isSandbox(config)) return { mode: 'sandbox', payUrl: null }
  const template = config.PAYMENT_CHECKOUT_URL
  if (template) {
    const payUrl = template
      .replace('{orderId}', encodeURIComponent(order.id))
      .replace('{amount}', String(order.amount_cents))
      .replace('{currency}', encodeURIComponent(order.currency))
    return { mode: 'redirect', payUrl }
  }
  return { mode: 'manual', payUrl: null }
}

async function runCreateOrder(
  tx: TxHandle,
  config: Config,
  userId: string,
  productCode: string,
): Promise<CreateOrderResult> {
  const sandbox = isSandbox(config)
  const product = await findProductRow(tx, productCode, sandbox)
  if (!product) throw new AppError('PRODUCT_NOT_FOUND', '商品不存在或尚未上架')

  if (config.PAYMENT_PROVIDER === 'none' && !sandbox) {
    throw new AppError('PAYMENT_UNAVAILABLE', '支付渠道尚未接入，暂时无法购买（兑换码仍然可用）')
  }

  // 同一商品的历史未支付订单先置为过期，避免堆积
  const scope = forUser(tx, userId)
  await scope.query(
    `UPDATE commerce_orders SET status = 'expired', updated_at = now()
     WHERE user_id = $1 AND product_code = $2 AND status = 'created' AND expires_at <= now()`,
    [productCode],
  )

  const provider = sandbox ? 'sandbox' : config.PAYMENT_PROVIDER === 'webhook' ? 'webhook' : 'none'
  const { rows } = await scope.query<OrderRow>(
    `INSERT INTO commerce_orders
       (user_id, product_code, product_kind, amount_cents, currency, status, provider, expires_at)
     VALUES ($1, $2, $3, $4, $5, 'created', $6, now() + interval '30 minutes')
     RETURNING id, user_id, product_code, product_kind, amount_cents, currency, status, provider,
               provider_ref, created_at, expires_at, paid_at`,
    [productCode, product.kind, product.price_cents, product.currency, provider],
  )
  const order = rows[0]
  return {
    order: { ...toOrderView(order), productTitle: product.title },
    checkout: checkoutInfo(config, order),
  }
}

/** 下单：幂等键 + 服务端定价；金额永远取自商品目录 */
export async function createOrder(
  db: Database,
  config: Config,
  userId: string,
  idempotencyKey: string,
  productCode: string,
): Promise<{ replay: boolean; value: CreateOrderResult }> {
  return withIdempotency(db, {
    userId,
    key: idempotencyKey,
    endpoint: 'POST /api/game/me/orders',
    request: { productCode },
    handler: (tx) => runCreateOrder(tx, config, userId, productCode),
  })
}

async function settleInTx(
  tx: TxHandle,
  userId: string,
  orderId: string,
  providerRef: string | null,
): Promise<SettleResult> {
  const scope = forUser(tx, userId)
  const { rows } = await scope.query<OrderRow>(
    `SELECT o.id, o.user_id, o.product_code, o.product_kind, o.amount_cents, o.currency, o.status,
            o.provider, o.provider_ref, o.created_at, o.expires_at, o.paid_at, p.title AS product_title
     FROM commerce_orders o
     JOIN commerce_products p ON p.code = o.product_code
     WHERE o.user_id = $1 AND o.id = $2
     FOR UPDATE OF o`,
    [orderId],
  )
  const order = rows[0]
  if (!order) throw new AppError('ORDER_NOT_FOUND', '订单不存在')

  if (order.status === 'paid') {
    return { order: toOrderView(order), entitlements: await getEntitlements(tx, userId), alreadyPaid: true }
  }
  // 迟到的支付（订单已过期）仍然兑现权益：钱已经收了，不能让人白付
  if (order.status === 'cancelled') {
    throw new AppError('ORDER_NOT_PAYABLE', '订单已关闭，无法完成支付')
  }

  // 履约用不限状态的商品查询：钱已经收了，商品随后下架也必须兑现
  const product = await findProductRowAnyStatus(tx, order.product_code)
  if (!product) throw new AppError('PRODUCT_NOT_FOUND', '订单对应的商品不存在，无法完成')

  const updated = await scope.query<OrderRow>(
    `UPDATE commerce_orders
     SET status = 'paid', paid_at = now(), provider_ref = coalesce($3, provider_ref), updated_at = now()
     WHERE user_id = $1 AND id = $2
     RETURNING id, user_id, product_code, product_kind, amount_cents, currency, status, provider,
               provider_ref, created_at, expires_at, paid_at`,
    // forUser 固定占用 $1：$2 = 订单 id，$3 = 渠道流水号
    [orderId, providerRef],
  )
  await grantProduct(tx, userId, product, 'order', order.id)
  return {
    order: { ...toOrderView(updated.rows[0]), productTitle: product.title },
    entitlements: await getEntitlements(tx, userId),
    alreadyPaid: false,
  }
}

/** 沙盒模拟支付：仅 COMMERCE_SANDBOX=1 时可用（生产启动即拒绝） */
export async function mockPayOrder(
  db: Database,
  config: Config,
  userId: string,
  orderId: string,
): Promise<SettleResult> {
  if (!isSandbox(config)) {
    throw new AppError('PAYMENT_UNAVAILABLE', '模拟支付仅在沙盒模式下可用')
  }
  return db.withTransaction((tx) => settleInTx(tx, userId, orderId, null))
}

/**
 * 支付回调入账：按 (provider, event_id) 幂等。
 * 金额与币种必须与订单一致，否则拒绝入账（防止篡改金额）。
 */
export async function settleFromWebhook(
  db: Database,
  input: {
    provider: 'webhook'
    eventId: string
    orderId: string
    amountCents: number
    currency: string
    providerRef: string | null
    payloadHash: string
  },
): Promise<{ replayed: boolean; result: SettleResult }> {
  return db.withTransaction(async (tx) => {
    const inserted = await tx.query<{ id: string }>(
      `INSERT INTO payment_events (provider, event_id, order_id, payload_hash)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (provider, event_id) DO NOTHING
       RETURNING id`,
      [input.provider, input.eventId, input.orderId, input.payloadHash],
    )
    const replayed = inserted.rows.length === 0

    if (replayed) {
      // 同一 eventId 只能对应同一笔请求：换订单或换报文都必须拒绝，
      // 否则「重放」就成了绕过金额校验的后门
      const existing = await tx.query<{ order_id: string | null; payload_hash: string }>(
        'SELECT order_id, payload_hash FROM payment_events WHERE provider = $1 AND event_id = $2',
        [input.provider, input.eventId],
      )
      const row = existing.rows[0]
      if (!row || row.order_id !== input.orderId || row.payload_hash !== input.payloadHash) {
        throw new AppError('IDEMPOTENCY_CONFLICT', '该支付事件已用于另一笔请求')
      }
    }

    const orderRows = await tx.query<OrderRow & { user_id: string }>(
      `SELECT id, user_id, product_code, product_kind, amount_cents, currency, status, provider,
              provider_ref, created_at, expires_at, paid_at
       FROM commerce_orders WHERE id = $1 FOR UPDATE`,
      [input.orderId],
    )
    const order = orderRows.rows[0]
    if (!order) throw new AppError('ORDER_NOT_FOUND', '订单不存在')

    // 无论是否重放都校验金额与币种
    if (order.amount_cents !== input.amountCents || order.currency !== input.currency) {
      throw new AppError('PAYMENT_AMOUNT_MISMATCH', '支付金额与订单不一致', {
        expected: order.amount_cents,
        received: input.amountCents,
      })
    }

    const result = await settleInTx(tx, order.user_id, input.orderId, input.providerRef)
    return { replayed, result }
  })
}

/**
 * 退款：关闭订单，并作废该订单的发放流水后重算权益。
 * 只影响这笔订单发放的部分：退新单不会动历史时长，退旧单才会缩短；
 * 单章与支持者权益在仍有其他有效流水时保留。
 */
export async function refundFromWebhook(
  db: Database,
  input: { provider: 'webhook'; eventId: string; orderId: string; payloadHash: string },
): Promise<{ replayed: boolean; orderId: string }> {
  return db.withTransaction(async (tx) => {
    const inserted = await tx.query<{ id: string }>(
      `INSERT INTO payment_events (provider, event_id, order_id, payload_hash)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (provider, event_id) DO NOTHING
       RETURNING id`,
      [input.provider, input.eventId, input.orderId, input.payloadHash],
    )
    const replayed = inserted.rows.length === 0
    if (replayed) {
      const existing = await tx.query<{ order_id: string | null; payload_hash: string }>(
        'SELECT order_id, payload_hash FROM payment_events WHERE provider = $1 AND event_id = $2',
        [input.provider, input.eventId],
      )
      const row = existing.rows[0]
      if (!row || row.order_id !== input.orderId || row.payload_hash !== input.payloadHash) {
        throw new AppError('IDEMPOTENCY_CONFLICT', '该支付事件已用于另一笔请求')
      }
      return { replayed: true, orderId: input.orderId }
    }

    const orderRows = await tx.query<{ id: string; user_id: string }>(
      'SELECT id, user_id FROM commerce_orders WHERE id = $1 FOR UPDATE',
      [input.orderId],
    )
    const order = orderRows.rows[0]
    if (!order) throw new AppError('ORDER_NOT_FOUND', '订单不存在')

    const scope = forUser(tx, order.user_id)
    await scope.query(
      `UPDATE commerce_orders SET status = 'cancelled', updated_at = now()
       WHERE user_id = $1 AND id = $2 AND status <> 'cancelled'`,
      [input.orderId],
    )
    // 只作废这笔订单的发放流水并重算权益：其他订单发放的部分不受影响
    await revokeOrderGrants(tx, order.user_id, input.orderId)
    return { replayed: false, orderId: input.orderId }
  })
}

/** 兑换码：只存哈希；同一用户同一码只能兑换一次 */
async function runRedeem(tx: TxHandle, userId: string, rawCode: string): Promise<RedeemResult> {
  const scope = forUser(tx, userId)
  const codeHash = sha256(rawCode.trim().toUpperCase())
  const { rows } = await tx.query<{
    id: string
    product_code: string
    max_uses: number
    used_count: number
    status: string
    expires_at: Date | string | null
  }>(
    `SELECT id, product_code, max_uses, used_count, status, expires_at
     FROM redeem_codes WHERE code_hash = $1 FOR UPDATE`,
    [codeHash],
  )
  const code = rows[0]
  if (!code || code.status !== 'active') throw new AppError('REDEEM_CODE_INVALID', '兑换码无效或已停用')
  if (code.expires_at && new Date(code.expires_at).getTime() <= Date.now()) {
    throw new AppError('REDEEM_CODE_INVALID', '兑换码已过期')
  }

  const already = await scope.query<{ id: string }>(
    'SELECT id FROM redeem_redemptions WHERE user_id = $1 AND code_id = $2',
    [code.id],
  )
  if (already.rows.length > 0) throw new AppError('REDEEM_CODE_USED', '你已经兑换过这个兑换码')

  const claimed = await tx.query<{ id: string }>(
    `UPDATE redeem_codes SET used_count = used_count + 1
     WHERE id = $1 AND used_count < max_uses
     RETURNING id`,
    [code.id],
  )
  if (claimed.rows.length === 0) throw new AppError('REDEEM_CODE_USED', '兑换码已被领完')

  await scope.query('INSERT INTO redeem_redemptions (code_id, user_id) VALUES ($2, $1)', [code.id])

  const product = await findProductRow(tx, code.product_code, true)
  if (!product) throw new AppError('PRODUCT_NOT_FOUND', '兑换码对应的商品已下架')
  await grantProduct(tx, userId, product, 'redeem', null)
  return { productCode: product.code, entitlements: await getEntitlements(tx, userId) }
}

export async function redeemCode(
  db: Database,
  userId: string,
  idempotencyKey: string,
  rawCode: string,
): Promise<{ replay: boolean; value: RedeemResult }> {
  return withIdempotency(db, {
    userId,
    key: idempotencyKey,
    endpoint: 'POST /api/game/me/redeem',
    request: { code: rawCode.trim().toUpperCase() },
    handler: (tx) => runRedeem(tx, userId, rawCode),
  })
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

function generateCode(): string {
  const bytes = randomBytes(12)
  let out = ''
  for (let i = 0; i < 12; i++) out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length]
  return `${out.slice(0, 4)}-${out.slice(4, 8)}-${out.slice(8, 12)}`
}

export interface CreateCodesInput {
  productCode: string
  count: number
  maxUses: number
  expiresInDays: number | null
  note: string | null
  actorUserId: string
}

/** 批量生成兑换码：明文只在本次响应里返回一次，库里只存哈希 */
export async function createRedeemCodes(
  db: Database,
  input: CreateCodesInput,
): Promise<{ codes: string[]; productCode: string }> {
  return db.withTransaction(async (tx) => {
    const product = await findProductRow(tx, input.productCode, true)
    if (!product) throw new AppError('PRODUCT_NOT_FOUND', '商品不存在')

    const codes: string[] = []
    for (let i = 0; i < input.count; i++) {
      const code = generateCode()
      codes.push(code)
      await tx.query(
        `INSERT INTO redeem_codes (code_hash, product_code, max_uses, expires_at, note, created_by)
         VALUES ($1, $2, $3, CASE WHEN $4::int IS NULL THEN NULL ELSE now() + make_interval(days => $4::int) END, $5, $6)`,
        [sha256(code), input.productCode, input.maxUses, input.expiresInDays, input.note, input.actorUserId],
      )
    }
    return { codes, productCode: input.productCode }
  })
}
