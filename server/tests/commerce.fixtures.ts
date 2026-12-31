/** 商业化测试夹具：与 fixtures.ts 的内容种子解耦，按需调用 */
import type { Queryable } from '../src/database/client'

export { TEST_CHAPTER } from './fixtures'

export interface TestProduct {
  code: string
  kind: 'chapter' | 'membership' | 'support'
  priceCents: number
  status?: 'draft' | 'published' | 'retired'
  chapterCode?: string
  durationDays?: number
  title?: string
}

/** 商业化测试用商品：按 code 幂等写入，不影响其他测试 */
export async function seedTestProducts(tx: Queryable, products: TestProduct[]): Promise<void> {
  let sort = 0
  for (const p of products) {
    await tx.query(
      `INSERT INTO commerce_products
         (code, kind, title, description, price_cents, currency, chapter_code, duration_days, status, sort_order)
       VALUES ($1, $2, $3, '', $4, 'CNY', $5, $6, $7, $8)
       ON CONFLICT (code) DO UPDATE SET
         price_cents = EXCLUDED.price_cents, status = EXCLUDED.status,
         chapter_code = EXCLUDED.chapter_code, duration_days = EXCLUDED.duration_days`,
      [
        p.code,
        p.kind,
        p.title ?? p.code,
        p.priceCents,
        p.chapterCode ?? null,
        p.durationDays ?? null,
        p.status ?? 'published',
        sort++,
      ],
    )
  }
}
