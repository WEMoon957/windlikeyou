/** 部署冒烟脚本：默认（未接入支付）、目录为空、无免费章节三类场景 */
import { mkdtempSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { parseApiMode, runSmoke } from '../scripts/smoke'
import type { SmokeResult } from '../scripts/smoke'
import { seedTestProducts } from './commerce.fixtures'
import { TEST_CHAPTER, TEST_CHAPTER_UNPLAYABLE } from './fixtures'
import { createClient, createTestContext } from './helpers'
import type { TestContext } from './helpers'

let ctx: TestContext
let empty: TestContext
let locked: TestContext

/** 把 runSmoke 的 request 注入到真实应用客户端（Cookie 由 createClient 与冒烟脚本各自在内存中处理） */
const runAgainst = (
  context: TestContext,
  expectApiMode?: 'http' | 'local',
): Promise<SmokeResult> => {
  const client = createClient(context)
  return runSmoke({
    baseUrl: context.baseUrl,
    request: (method, path, init) => client.request(method, path, init),
    ...(expectApiMode ? { expectApiMode } : {}),
  })
}

const byId = (result: SmokeResult): Record<string, SmokeResult['checks'][number]> =>
  Object.fromEntries(result.checks.map((check) => [check.id, check]))

beforeAll(async () => {
  // 默认场景：一个已发布的会员商品（不绑定章节，章节仍免费）
  ctx = await createTestContext()
  await ctx.db.withTransaction((tx) =>
    seedTestProducts(tx, [
      { code: 'membership_30', kind: 'membership', priceCents: 1800, durationDays: 30 },
    ]),
  )
  // 目录为空：不灌入任何商品
  empty = await createTestContext()
  // 无免费章节：覆盖全部已发布章节的单章商品
  locked = await createTestContext()
  await locked.db.withTransaction((tx) =>
    seedTestProducts(tx, [
      { code: 'chapter_ch1', kind: 'chapter', priceCents: 600, chapterCode: TEST_CHAPTER },
      { code: 'chapter_ch2', kind: 'chapter', priceCents: 600, chapterCode: TEST_CHAPTER_UNPLAYABLE },
    ]),
  )
}, 180_000)

afterAll(async () => {
  await Promise.all([ctx.close(), empty.close(), locked.close()])
})

describe('部署冒烟脚本', () => {
  it('默认场景（未接入支付）：全部检查为通过或提示，没有失败项', async () => {
    const result = await runAgainst(ctx)
    expect(result.checks).toHaveLength(11)
    expect(result.summary).toMatchObject({ total: 11, fail: 0 })
    expect(result.ok).toBe(true)
    expect(result.checks.filter((c) => c.status === 'fail')).toEqual([])

    const checks = byId(result)
    expect(checks.health.status).toBe('pass')
    expect(checks.dbHealth.status).toBe('pass')
    // 测试上下文未挂载前端产物：根路径退化为存活探针 JSON，应给提示而非失败
    expect(checks.root.status).toBe('warn')
    expect(checks.root.message).toContain('存活探针')
    expect(checks.session.status).toBe('pass')
    expect(checks.catalog.status).toBe('pass')
    expect(checks.catalog.details).toMatchObject({ productCount: 1, sandbox: false, payment: 'none' })
    expect(checks.entitlements.status).toBe('pass')
    expect(checks.chapters.status).toBe('pass')
    // 未接入支付：下单返回 503 PAYMENT_UNAVAILABLE，记为提示
    expect(checks.order.status).toBe('warn')
    expect(checks.order.message).toContain('PAYMENT_UNAVAILABLE')
    expect(checks.telemetry.status).toBe('pass')
    expect(checks.adminMetrics.status).toBe('pass')
    // 未挂载前端产物：没有模式标记，给提示而不是失败
    expect(checks.apiMode.status).toBe('warn')
    expect(checks.apiMode.message).toContain('qf-api-mode')

    // 输出里说明了埋点残留，且不含任何会话 Cookie 名称/值
    expect(result.notes.join('')).toContain('props.smoke')
    expect(JSON.stringify(result)).not.toContain('qf_game_session')

    // 冒烟确实在服务端留下一条 props.smoke = '1' 的 page_view 埋点
    const ev = await ctx.db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM telemetry_events
       WHERE event_name = 'page_view' AND props->>'smoke' = '1'`,
    )
    expect(ev.rows[0].n).toBeGreaterThan(0)
  })

  it('目录为空：商品目录与下单检查标记为提示，不产生失败项', async () => {
    const result = await runAgainst(empty)
    expect(result.ok).toBe(true)
    const checks = byId(result)
    expect(checks.catalog.status).toBe('warn')
    expect(checks.catalog.details).toMatchObject({ productCount: 0 })
    expect(checks.order.status).toBe('warn')
    expect(checks.order.message).toContain('商品目录为空')
    // 没有章节商品时全部章节免费
    expect(checks.chapters.status).toBe('pass')
  })

  it('前端模式标记：与预期不符判失败（防止静默退回 local 模式）', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'qf-smoke-'))
    writeFileSync(
      path.join(dir, 'index.html'),
      '<!doctype html><html><head><meta name="qf-api-mode" content="http" /></head><body></body></html>',
    )
    const withFrontend = await createTestContext({}, { publicDir: dir })
    try {
      expect(parseApiMode('<meta name="qf-api-mode" content="local" />')).toBe('local')
      expect(parseApiMode('<html></html>')).toBeNull()

      const matched = await runAgainst(withFrontend, 'http')
      expect(byId(matched).apiMode.status).toBe('pass')
      expect(byId(matched).apiMode.details).toMatchObject({ detected: 'http', expected: 'http' })
      expect(matched.ok).toBe(true)

      const mismatched = await runAgainst(withFrontend, 'local')
      expect(byId(mismatched).apiMode.status).toBe('fail')
      expect(byId(mismatched).apiMode.message).toContain('与预期不符')
      expect(mismatched.ok).toBe(false)
    } finally {
      await withFrontend.close()
    }
  })

  it('无免费章节：章节检查标记为提示并说明新玩家无法开始', async () => {
    const result = await runAgainst(locked)
    expect(result.ok).toBe(true)
    const checks = byId(result)
    expect(checks.catalog.status).toBe('pass')
    expect(checks.catalog.details).toMatchObject({ productCount: 2 })
    expect(checks.chapters.status).toBe('warn')
    expect(checks.chapters.message).toContain('没有免费章节')
    expect(checks.chapters.details).toMatchObject({ freeCount: 0 })
  })
})
