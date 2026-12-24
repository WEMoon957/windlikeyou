/**
 * 真实种子：把前端硬编码内容（catalog / characters / 剧情章节 / 资产清单）灌入数据库，
 * 再用 HTTP 走通《无声之城》到结局。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { seedContent } from '../src/database/seedContent'
import type { SeedContent } from '../src/database/seedContent'
import { loadFrontendContent } from '../scripts/loadContent'
import { createClient, createTestContext, idemKey } from './helpers'
import type { TestClient, TestContext } from './helpers'

const CHAPTER = 'game-2'
const VERSION = 1

const PATH_STAY: Record<string, string> = {
  'wake-choice': 'ask',
  'needle-choice': 'needle',
  'maple-choice': 'why-shop',
  'guard-choice': 'reveal',
  crossroad: 'stay',
}
const PATH_RETURN: Record<string, string> = {
  'wake-choice': 'medicine',
  'needle-choice': 'needle',
  'maple-choice': 'why-not-report',
  'guard-choice': 'listen',
  crossroad: 'return',
}
const PATH_NIGHT: Record<string, string> = {
  'wake-choice': 'look',
  'needle-choice': 'press',
  'maple-choice': 'silent',
  'guard-choice': 'hide',
  crossroad: 'night',
}

interface WalkNode {
  id: string
  entry: boolean
  choices: { id: string; kind: string; target: string }[]
}

interface AdvanceBody {
  node: { id: string; choices: unknown[]; visual?: unknown }
  chapterCompleted: boolean
  ending: { id: string } | null
  state: { stats: { cluesCollected: number; endingsUnlocked: number; chaptersCompleted: number } }
}

let ctx: TestContext
let content: SeedContent

beforeAll(async () => {
  ctx = await createTestContext()
  content = await loadFrontendContent()
  await ctx.db.withTransaction((tx) => seedContent(tx, content))
}, 180_000)

afterAll(async () => {
  await ctx.close()
})

async function loadNodes(client: TestClient): Promise<Map<string, WalkNode>> {
  const list = await client.request('GET', `/api/game/chapters/${CHAPTER}/nodes`)
  expect(list.status, list.text).toBe(200)
  return new Map(list.body.nodes.map((n: WalkNode) => [n.id, n]))
}

async function step(
  client: TestClient,
  nodes: Map<string, WalkNode>,
  nodeId: string,
  picks: Record<string, string>,
): Promise<AdvanceBody> {
  const node = nodes.get(nodeId)
  if (!node) throw new Error(`节点 ${nodeId} 不在已发布清单中`)
  const choice = node.choices.find((c) => c.id === (picks[nodeId] ?? 'go'))
  if (!choice) throw new Error(`节点 ${nodeId} 没有出口 ${picks[nodeId] ?? 'go'}`)

  const res = await client.request('POST', '/api/game/me/advance', {
    key: idemKey('walk'),
    body: {
      chapterId: CHAPTER,
      chapterVersion: VERSION,
      nodeId,
      action: { type: choice.kind === 'next' ? 'continue' : choice.kind, targetId: choice.id },
    },
  })
  expect(res.status, `节点 ${nodeId} 推进失败：${res.text}`).toBe(200)
  return res.body as AdvanceBody
}

/** 从入口（或指定节点）一路推进到结局节点 */
async function playthrough(
  client: TestClient,
  picks: Record<string, string>,
  options: { from?: string; stopAt?: string } = {},
): Promise<AdvanceBody> {
  const nodes = await loadNodes(client)
  const entry = [...nodes.values()].find((n) => n.entry)
  if (!entry) throw new Error('章节没有入口节点')

  let nodeId = options.from ?? entry.id
  let last: AdvanceBody | null = null
  for (let i = 0; i < 80; i++) {
    last = await step(client, nodes, nodeId, picks)
    nodeId = last.node.id
    if (last.node.choices.length === 0) break
    if (options.stopAt && nodeId === options.stopAt) break
  }
  if (!last) throw new Error('章节没有推进')
  return last
}

async function newGuest(): Promise<{ client: TestClient; userId: string }> {
  const client = createClient(ctx)
  const session = await client.request('POST', '/api/game/session')
  return { client, userId: session.body.guestId as string }
}

describe('真实种子', () => {
  it('写入剧情章节、节点、选项、条件、效果与结局（含封面与结局插画 assetId）', async () => {
    const chapter = content.storyChapters?.find((c) => c.code === CHAPTER)
    expect(chapter).toBeTruthy()

    const nodes = await ctx.db.query<{ count: number; entry: number }>(
      `SELECT count(*)::int AS count, count(*) FILTER (WHERE n.is_entry)::int AS entry
       FROM story_nodes n JOIN story_chapters c ON c.id = n.chapter_id
       WHERE c.code = $1 AND n.version = $2`,
      [CHAPTER, VERSION],
    )
    expect(nodes.rows[0].count).toBe(chapter?.nodes.length)
    expect(nodes.rows[0].entry).toBe(1)

    const entry = await ctx.db.query<{ visual: { illustration?: string }; status: string; origin: string }>(
      `SELECT n.visual, n.status, n.origin FROM story_nodes n
       JOIN story_chapters c ON c.id = n.chapter_id
       WHERE c.code = $1 AND n.code = 'open-panorama'`,
      [CHAPTER],
    )
    expect(entry.rows[0]).toMatchObject({ status: 'published', origin: 'canon' })
    expect(entry.rows[0].visual.illustration).toBe('ill-wusheng-panorama')

    const conditions = await ctx.db.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM story_conditions sc
       JOIN story_choices ch ON ch.id = sc.owner_id
       JOIN story_nodes n ON n.id = ch.node_id
       WHERE sc.owner_type = 'choice' AND n.code = 'crossroad' AND ch.code = 'night'`,
    )
    expect(conditions.rows[0].count).toBe(3)

    const effects = await ctx.db.query<{ kind: string }>(
      `SELECT kind FROM story_effects e JOIN story_nodes n ON n.id = e.owner_id
       WHERE e.owner_type = 'node' AND n.code = 'end-stay' ORDER BY e.sort_order`,
    )
    expect(effects.rows.map((r) => r.kind)).toEqual(['complete_chapter', 'unlock_ending'])

    const endings = await ctx.db.query<{ code: string; illustration_asset_id: string | null }>(
      `SELECT code, illustration_asset_id FROM story_endings
       WHERE code = ANY($1::text[]) ORDER BY code`,
      [['end-ruyi-lamp', 'end-palace-return', 'end-night-luofeng']],
    )
    expect(endings.rows).toEqual([
      { code: 'end-night-luofeng', illustration_asset_id: 'ending-night-luofeng' },
      { code: 'end-palace-return', illustration_asset_id: 'ending-palace-return' },
      { code: 'end-ruyi-lamp', illustration_asset_id: 'ending-ruyi-lamp' },
    ])

    // 章节目录：封面 assetId + 无玩家上下文时 unlocked 为 true
    const chapters = await createClient(ctx).request('GET', '/api/game/chapters', { anonymous: true })
    const summary = chapters.body.find((c: { id: string }) => c.id === CHAPTER)
    expect(summary).toMatchObject({ id: CHAPTER, playable: true, coverAssetId: 'cover-wusheng', unlocked: true })

    // 资产清单为空时跳过，不报错；非空时与清单一致
    const assets = await createClient(ctx).request('GET', '/api/game/assets', { anonymous: true })
    expect(assets.status).toBe(200)
    const manifestPlayable = (content.assets ?? []).filter(
      (a) => a.status === 'approved' || a.status === 'published',
    )
    expect(assets.body.length).toBe(manifestPlayable.length)
  })

  it('HTTP 走通《无声之城》到结局：线索不重复发放、章节完成、结局解锁', async () => {
    const paths: [string, Record<string, string>, string][] = [
      ['stay', PATH_STAY, 'end-ruyi-lamp'],
      ['return', PATH_RETURN, 'end-palace-return'],
      ['night', PATH_NIGHT, 'end-night-luofeng'],
    ]

    for (const [name, picks, endingId] of paths) {
      const { client, userId } = await newGuest()
      const result = await playthrough(client, picks)

      expect(result.chapterCompleted, `${name} 分支未完成章节`).toBe(true)
      expect(result.ending?.id).toBe(endingId)
      expect(result.state.stats).toMatchObject({ chaptersCompleted: 1, endingsUnlocked: 1 })

      // 已解锁结局清单：只含本次走通的结局，供前端区分已解锁与未解锁
      const myEndings = await client.request('GET', '/api/game/me/endings')
      expect(myEndings.body.endingIds).toEqual([endingId])

      const clues = await client.request('GET', '/api/game/me/clues')
      const clueIds: string[] = clues.body.clueIds
      expect(new Set(clueIds).size).toBe(clueIds.length)
      expect(clueIds).toEqual(
        expect.arrayContaining([
          'clue-lingxi-trace',
          'clue-black-qi',
          'clue-half-maple',
          'clue-watched-ruyi',
          'clue-oral-order',
          'clue-secret-report',
          'clue-anon-letter',
        ]),
      )

      // 同一线索被多个节点发放时只收录一条（night 分支的 clue-oral-order 会被发放两次）
      const rows = await ctx.db.query<{ code: string; count: number }>(
        `SELECT c.code, count(*)::int AS count FROM player_clues pc
         JOIN story_clues c ON c.id = pc.clue_id WHERE pc.user_id = $1 GROUP BY c.code`,
        [userId],
      )
      expect(rows.rows.every((r) => r.count === 1)).toBe(true)
      expect(rows.rows.length).toBe(clueIds.length)

      const completed = await ctx.db.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM player_chapter_records pc
         JOIN story_chapters c ON c.id = pc.chapter_id WHERE pc.user_id = $1 AND c.code = $2`,
        [userId, CHAPTER],
      )
      expect(completed.rows[0].count).toBe(1)
    }
  })

  it('节点 visual 只返回 assetId，不含文件路径', async () => {
    const { client } = await newGuest()
    const nodes = await loadNodes(client)
    expect(nodes.size).toBeGreaterThan(0)

    const list = await client.request('GET', `/api/game/chapters/${CHAPTER}/nodes`)
    const assetIds: string[] = []
    for (const node of list.body.nodes as { visual?: { background?: string; illustration?: string; characters?: { assetId?: string }[] } }[]) {
      const visual = node.visual
      if (!visual) continue
      if (visual.background) assetIds.push(visual.background)
      if (visual.illustration) assetIds.push(visual.illustration)
      for (const character of visual.characters ?? []) if (character.assetId) assetIds.push(character.assetId)
    }
    expect(assetIds.length).toBeGreaterThan(0)
    expect(assetIds.every((id) => !id.includes('/') && !/\.(svg|webp|png|jpe?g)$/i.test(id))).toBe(true)
    expect(list.text).not.toContain('game-assets/')
    expect(list.text).not.toMatch(/\.(svg|webp|png|jpe?g)/i)

    const first = await step(client, nodes, 'open-panorama', {})
    expect(first.node.id).toBe('open-street')
    expect(first.node.visual).toMatchObject({ background: 'bg-wusheng-street' })
  })

  it('结局节点自带结局 id：续玩落在结局节点时前端可还原结局卡片', async () => {
    const { client } = await newGuest()
    const list = await client.request('GET', `/api/game/chapters/${CHAPTER}/nodes`)
    expect(list.status, list.text).toBe(200)

    const endingIds: string[] = []
    for (const node of list.body.nodes as { id: string; type: string; endingId?: string }[]) {
      if (node.type === 'ending') {
        expect(node.endingId, `结局节点 ${node.id} 缺少 endingId`).toBeTruthy()
        endingIds.push(node.endingId as string)
      } else {
        expect(node.endingId, `非结局节点 ${node.id} 不应带 endingId`).toBeUndefined()
      }
    }
    expect(endingIds.sort()).toEqual(['end-night-luofeng', 'end-palace-return', 'end-ruyi-lamp'])

    const endings = await client.request('GET', '/api/game/endings')
    const published = new Set((endings.body as { id: string }[]).map((e) => e.id))
    for (const id of endingIds) expect(published.has(id), `结局 ${id} 未发布`).toBe(true)
  })

  it('种子可重复执行：节点 id 不变、进行中的玩家可继续推进', async () => {
    const before = await ctx.db.query<{ id: string }>(
      `SELECT n.id FROM story_nodes n JOIN story_chapters c ON c.id = n.chapter_id
       WHERE c.code = $1 AND n.version = $2 ORDER BY n.code`,
      [CHAPTER, VERSION],
    )

    const { client } = await newGuest()
    const mid = await playthrough(client, PATH_NIGHT, { stopAt: 'maple-choice' })
    expect(mid.node.id).toBe('maple-choice')

    await ctx.db.withTransaction((tx) => seedContent(tx, content))

    const after = await ctx.db.query<{ id: string }>(
      `SELECT n.id FROM story_nodes n JOIN story_chapters c ON c.id = n.chapter_id
       WHERE c.code = $1 AND n.version = $2 ORDER BY n.code`,
      [CHAPTER, VERSION],
    )
    expect(after.rows).toEqual(before.rows)

    const result = await playthrough(client, PATH_NIGHT, { from: 'maple-choice' })
    expect(result.chapterCompleted).toBe(true)
    expect(result.ending?.id).toBe('end-night-luofeng')
  }, 120_000)

  it('历史大事件：匿名可读取已发布的首条事件「芈琳娜乔迁新皇宫」', async () => {
    const c = createClient(ctx)
    const list = await c.request('GET', '/api/game/history/events', { anonymous: true })
    expect(list.status).toBe(200)
    const summary = list.body.find((e: { id: string }) => e.id === 'milinna-palace-move')
    expect(summary).toMatchObject({
      id: 'milinna-palace-move',
      title: '芈琳娜乔迁新皇宫',
      eventDate: '2026-12-23',
      category: 'royal',
      importance: 'national_major',
      status: 'published',
      eventStatus: 'occurred',
      relatedCharacters: [{ id: 'mi-linna', name: '芈琳娜' }],
    })

    const detail = await c.request('GET', '/api/game/history/events/milinna-palace-move', { anonymous: true })
    expect(detail.status).toBe(200)
    expect(detail.body.title).toBe('芈琳娜乔迁新皇宫')
    expect(detail.body.historicalSignificance).toContain('重要见证')
    expect(detail.body.relatedEvents).toEqual([])
  })
})
