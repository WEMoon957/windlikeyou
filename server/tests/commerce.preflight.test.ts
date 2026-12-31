/** 付费章节上架预检（preflight）：内容完整性 + 资产 + 商品 + 存量玩家影响 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { evaluatePaidChapter } from '../src/modules/commerce/preflight'
import type { Check, PreflightReport } from '../src/modules/commerce/preflight'
import { seedTestProducts, TEST_CHAPTER } from './commerce.fixtures'
import { createTestContext } from './helpers'
import type { TestContext } from './helpers'

const PRODUCT_CODE = 'chapter_ch1'

let ctx: TestContext

beforeAll(async () => {
  ctx = await createTestContext()
}, 120_000)

afterAll(async () => {
  await ctx.close()
})

beforeEach(async () => {
  await resetToBaseline()
})

const checkByName = (report: PreflightReport, name: string): Check => {
  const check = report.checks.find((c) => c.name === name)
  if (!check) throw new Error(`报告缺少检查项：${name}`)
  return check
}

async function chapterId(): Promise<string> {
  const { rows } = await ctx.db.query<{ id: string }>('SELECT id FROM story_chapters WHERE code = $1', [TEST_CHAPTER])
  return rows[0].id
}

async function nodeIdByCode(code: string): Promise<string> {
  const { rows } = await ctx.db.query<{ id: string }>(
    'SELECT id FROM story_nodes WHERE chapter_id = $1 AND code = $2',
    [await chapterId(), code],
  )
  return rows[0].id
}

/** 每个用例前恢复为「可上架基线」：夹具 ch1 去掉不可达的 orphan，并挂上已发布章节商品 */
async function resetToBaseline(): Promise<void> {
  await ctx.db.withTransaction(async (tx) => {
    const chapter = await tx.query<{ id: string }>('SELECT id FROM story_chapters WHERE code = $1', [TEST_CHAPTER])
    const id = chapter.rows[0].id
    // 夹具为覆盖 NODE_NOT_REACHABLE 预置了孤儿节点；预检用例按需构造，这里只保留可上架基线的 5 个节点
    await tx.query(
      "DELETE FROM story_nodes WHERE chapter_id = $1 AND code NOT IN ('start', 'mid', 'ask', 'clue', 'end')",
      [id],
    )
    await tx.query(
      `UPDATE story_chapters SET status = 'published', playable = true, deleted_at = NULL, version = 1 WHERE id = $1`,
      [id],
    )
    await tx.query(
      `UPDATE story_nodes SET status = 'published', visual = '{}'::jsonb WHERE chapter_id = $1`,
      [id],
    )
    for (const [code, type, isEntry] of [
      ['start', 'narration', true],
      ['mid', 'dialogue', false],
      ['ask', 'dialogue', false],
      ['clue', 'clue', false],
      ['end', 'chapter_end', false],
    ] as const) {
      await tx.query('UPDATE story_nodes SET type = $2, is_entry = $3 WHERE chapter_id = $1 AND code = $4', [
        id,
        type,
        isEntry,
        code,
      ])
    }
    // 清空商品、存量进度与存档，只保留基线章节商品
    await tx.query('DELETE FROM commerce_products')
    await tx.query('DELETE FROM save_versions')
    await tx.query('DELETE FROM save_slots')
    await tx.query('DELETE FROM player_progress')
    await seedTestProducts(tx, [
      { code: PRODUCT_CODE, kind: 'chapter', priceCents: 1200, chapterCode: TEST_CHAPTER, status: 'published' },
    ])
  })
}

describe('付费章节上架预检', () => {
  it('可上架的完整章节仅剩 warning，ok === true', async () => {
    const report = await evaluatePaidChapter(ctx.db, TEST_CHAPTER)
    expect(report.chapterCode).toBe(TEST_CHAPTER)
    expect(report.ok).toBe(true)
    expect(report.blockers).toEqual([])
    expect(report.checks.filter((c) => c.level === 'blocker').every((c) => c.ok)).toBe(true)

    // 夹具里没有第二个免费可玩章节：触发 warning 但不阻断上架
    const free = checkByName(report, '免费可玩章节')
    expect(free.level).toBe('warning')
    expect(free.ok).toBe(false)
    expect(free.detail).toContain('没有其他免费的已发布可玩章节')
    expect(report.warnings).toContain(free)

    // 基线没有存量进度 / 存档，存量玩家 warning 通过
    expect(checkByName(report, '存量玩家影响').ok).toBe(true)
    expect(report.warnings).toHaveLength(1)
  })

  it('缺少章节商品 → 阻断', async () => {
    await ctx.db.query('DELETE FROM commerce_products')
    const report = await evaluatePaidChapter(ctx.db, TEST_CHAPTER)
    expect(report.ok).toBe(false)
    const missing = checkByName(report, '章节商品存在')
    expect(missing.level).toBe('blocker')
    expect(missing.ok).toBe(false)
    expect(missing.detail).toContain(TEST_CHAPTER)
    expect(report.blockers).toContain(missing)
  })

  it('商品为 draft → 默认期望 published 阻断；显式 expectStatus=draft 时状态检查通过', async () => {
    await ctx.db.withTransaction((tx) =>
      seedTestProducts(tx, [
        { code: PRODUCT_CODE, kind: 'chapter', priceCents: 1200, chapterCode: TEST_CHAPTER, status: 'draft' },
      ]),
    )
    const report = await evaluatePaidChapter(ctx.db, TEST_CHAPTER)
    expect(report.ok).toBe(false)
    const status = checkByName(report, '商品上架状态')
    expect(status.level).toBe('blocker')
    expect(status.ok).toBe(false)
    expect(status.detail).toContain('draft')
    expect(status.detail).toContain('published')
    expect(report.blockers).toContain(status)

    const asDraft = await evaluatePaidChapter(ctx.db, TEST_CHAPTER, { expectStatus: 'draft' })
    expect(checkByName(asDraft, '商品上架状态').ok).toBe(true)
    expect(asDraft.ok).toBe(true)
  })

  it('存在不可达节点 → 阻断并在报告中列出节点 code', async () => {
    const id = await chapterId()
    await ctx.db.query(
      `INSERT INTO story_nodes (chapter_id, version, code, type, status, sort_order)
       VALUES ($1, 1, 'island', 'dialogue', 'published', 99)`,
      [id],
    )
    const report = await evaluatePaidChapter(ctx.db, TEST_CHAPTER)
    expect(report.ok).toBe(false)
    const reach = checkByName(report, '节点可达性')
    expect(reach.level).toBe('blocker')
    expect(reach.ok).toBe(false)
    expect(reach.detail).toContain('island')
    expect(report.blockers).toContain(reach)
  })

  it('节点未审核（draft / pending_author）→ 阻断并列出节点 code 与状态', async () => {
    await ctx.db.query("UPDATE story_nodes SET status = 'draft' WHERE code = 'mid'")
    await ctx.db.query("UPDATE story_nodes SET status = 'pending_author' WHERE code = 'ask'")
    const report = await evaluatePaidChapter(ctx.db, TEST_CHAPTER)
    expect(report.ok).toBe(false)
    const audit = checkByName(report, '节点审核状态')
    expect(audit.ok).toBe(false)
    expect(audit.detail).toContain('mid')
    expect(audit.detail).toContain('draft')
    expect(audit.detail).toContain('ask')
    expect(audit.detail).toContain('pending_author')
    expect(report.blockers).toContain(audit)
  })

  it('价格为 0 → 阻断', async () => {
    await ctx.db.withTransaction((tx) =>
      seedTestProducts(tx, [
        { code: PRODUCT_CODE, kind: 'chapter', priceCents: 0, chapterCode: TEST_CHAPTER, status: 'published' },
      ]),
    )
    const report = await evaluatePaidChapter(ctx.db, TEST_CHAPTER)
    expect(report.ok).toBe(false)
    const price = checkByName(report, '商品价格与币种')
    expect(price.ok).toBe(false)
    expect(price.detail).toContain('price_cents = 0')
    expect(report.blockers).toContain(price)
  })

  it('节点引用了未登记或未过审的资产 → 阻断并列出 assetId', async () => {
    await ctx.db.query(`INSERT INTO game_assets (asset_id, asset_type, status) VALUES ('bg-draft', 'background', 'draft')`)
    await ctx.db.query(`UPDATE story_nodes SET visual = $1::jsonb WHERE code = 'start'`, [
      JSON.stringify({
        background: 'bg-missing',
        illustration: 'bg-draft',
        characters: [{ assetId: 'char-missing' }],
      }),
    ])
    const report = await evaluatePaidChapter(ctx.db, TEST_CHAPTER)
    expect(report.ok).toBe(false)
    const assets = checkByName(report, '节点图片资产')
    expect(assets.ok).toBe(false)
    expect(assets.detail).toContain('bg-missing')
    expect(assets.detail).toContain('char-missing')
    expect(assets.detail).toContain('bg-draft')
    expect(assets.detail).toContain('draft')
    expect(report.blockers).toContain(assets)
  })

  it('没有结局节点或存在无出口节点 → 阻断', async () => {
    await ctx.db.query("UPDATE story_nodes SET type = 'dialogue' WHERE code = 'end'")
    const report = await evaluatePaidChapter(ctx.db, TEST_CHAPTER)
    expect(report.ok).toBe(false)
    const complete = checkByName(report, '章节完整性')
    expect(complete.ok).toBe(false)
    expect(complete.detail).toContain('没有结局节点')
    expect(complete.detail).toContain('end')
    expect(report.blockers).toContain(complete)
  })

  it('有存量玩家进度或存档指向该章节 → 仅 warning 并列出受影响人数', async () => {
    const id = await chapterId()
    const nodeId = await nodeIdByCode('start')
    const u1 = (await ctx.db.query<{ id: string }>("INSERT INTO users (kind) VALUES ('guest') RETURNING id")).rows[0].id
    const u2 = (await ctx.db.query<{ id: string }>("INSERT INTO users (kind) VALUES ('guest') RETURNING id")).rows[0].id

    await ctx.db.query(
      `INSERT INTO player_progress (user_id, chapter_id, chapter_version, status, last_node_id)
       VALUES ($1, $2, 1, 'in_progress', $3)`,
      [u1, id, nodeId],
    )
    const saveId = (
      await ctx.db.query<{ id: string }>(
        `INSERT INTO save_slots (user_id, slot, name, origin) VALUES ($1, 1, '存档一', 'cloud') RETURNING id`,
        [u2],
      )
    ).rows[0].id
    const versionId = (
      await ctx.db.query<{ id: string }>(
        `INSERT INTO save_versions (save_id, version_no, chapter_id, chapter_version, node_id)
         VALUES ($1, 1, $2, 1, $3) RETURNING id`,
        [saveId, id, nodeId],
      )
    ).rows[0].id
    await ctx.db.query('UPDATE save_slots SET current_version_id = $1 WHERE id = $2', [versionId, saveId])

    const report = await evaluatePaidChapter(ctx.db, TEST_CHAPTER)
    expect(report.ok).toBe(true)
    const affected = checkByName(report, '存量玩家影响')
    expect(affected.level).toBe('warning')
    expect(affected.ok).toBe(false)
    expect(affected.detail).toContain('2 名玩家')
    expect(report.warnings).toContain(affected)
  })
})
