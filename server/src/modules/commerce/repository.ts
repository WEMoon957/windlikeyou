import type { Queryable } from '../../database/client'
import { forUser } from '../../database/repositories/userScope'

export type ProductKind = 'chapter' | 'membership' | 'support'

export interface ProductRow {
  id: string
  code: string
  kind: ProductKind
  title: string
  description: string
  price_cents: number
  currency: string
  chapter_code: string | null
  duration_days: number | null
  status: string
  sort_order: number
}

export interface ProductView {
  code: string
  kind: ProductKind
  title: string
  description: string
  priceCents: number
  currency: string
  chapterId: string | null
  durationDays: number | null
  status: string
  /** 沙盒模式下才可见的未发布商品 */
  sandboxOnly: boolean
}

export interface OrderRow {
  id: string
  user_id: string
  product_code: string
  product_kind: ProductKind
  amount_cents: number
  currency: string
  status: 'created' | 'paid' | 'expired' | 'cancelled'
  provider: 'none' | 'sandbox' | 'webhook'
  provider_ref: string | null
  created_at: Date | string
  expires_at: Date | string
  paid_at: Date | string | null
  product_title?: string
}

const PRODUCT_SELECT = `
  SELECT id, code, kind, title, description, price_cents, currency, chapter_code, duration_days, status, sort_order
  FROM commerce_products`

/** 沙盒模式下未发布（非 retired）的商品也视作可购买，用于演示与联调 */
const purchasableWhere = (paramIndex: number) =>
  `(status = 'published' OR ($${paramIndex}::boolean AND status <> 'retired'))`

export const toProductView = (row: ProductRow, sandbox: boolean): ProductView => ({
  code: row.code,
  kind: row.kind,
  title: row.title,
  description: row.description,
  priceCents: row.price_cents,
  currency: row.currency,
  chapterId: row.chapter_code,
  durationDays: row.duration_days,
  status: row.status,
  sandboxOnly: sandbox && row.status !== 'published',
})

export async function listProductRows(db: Queryable, sandbox: boolean): Promise<ProductRow[]> {
  const { rows } = await db.query<ProductRow>(
    `${PRODUCT_SELECT} WHERE ${purchasableWhere(1)} ORDER BY sort_order, code`,
    [sandbox],
  )
  return rows
}

export async function findProductRow(db: Queryable, code: string, sandbox: boolean): Promise<ProductRow | null> {
  const { rows } = await db.query<ProductRow>(
    `${PRODUCT_SELECT} WHERE code = $1 AND ${purchasableWhere(2)}`,
    [code, sandbox],
  )
  return rows[0] ?? null
}

/** 章节商品：没有已发布商品即视为免费章节（向后兼容） */
/** 履约用：不限状态。已收款订单即使商品随后下架也必须能兑现权益 */
export async function findProductRowAnyStatus(db: Queryable, code: string): Promise<ProductRow | null> {
  const { rows } = await db.query<ProductRow>(`${PRODUCT_SELECT} WHERE code = $1`, [code])
  return rows[0] ?? null
}

export async function findChapterProductRow(
  db: Queryable,
  chapterCode: string,
  sandbox: boolean,
): Promise<ProductRow | null> {
  const { rows } = await db.query<ProductRow>(
    `${PRODUCT_SELECT} WHERE kind = 'chapter' AND chapter_code = $1 AND ${purchasableWhere(2)}`,
    [chapterCode, sandbox],
  )
  return rows[0] ?? null
}

export interface EntitlementRow {
  kind: 'chapter' | 'membership' | 'supporter'
  code: string
  granted_at: Date | string
  expires_at: Date | string | null
}

/** 玩家当前有效权益（过期的会员不返回） */
export async function listEntitlementRows(tx: Queryable, userId: string): Promise<EntitlementRow[]> {
  const scope = forUser(tx, userId)
  const { rows } = await scope.query<EntitlementRow>(
    `SELECT kind, code, granted_at, expires_at FROM player_entitlements
     WHERE user_id = $1 AND (expires_at IS NULL OR expires_at > now())
     ORDER BY kind, code`,
  )
  return rows
}

/** 章节是否已解锁：单章权益或有效会员 */
export async function hasChapterEntitlement(tx: Queryable, userId: string, chapterCode: string): Promise<boolean> {
  const scope = forUser(tx, userId)
  const { rows } = await scope.query<{ ok: number }>(
    `SELECT 1 AS ok FROM player_entitlements
     WHERE user_id = $1
       AND (expires_at IS NULL OR expires_at > now())
       AND ((kind = 'chapter' AND code = $2) OR kind = 'membership')
     LIMIT 1`,
    [chapterCode],
  )
  return rows.length > 0
}

export async function listOrderRows(tx: Queryable, userId: string, limit: number): Promise<OrderRow[]> {
  const scope = forUser(tx, userId)
  const { rows } = await scope.query<OrderRow>(
    `SELECT o.id, o.user_id, o.product_code, o.product_kind, o.amount_cents, o.currency, o.status,
            o.provider, o.provider_ref, o.created_at, o.expires_at, o.paid_at, p.title AS product_title
     FROM commerce_orders o
     JOIN commerce_products p ON p.code = o.product_code
     WHERE o.user_id = $1
     ORDER BY o.created_at DESC
     LIMIT $2`,
    [limit],
  )
  return rows
}
