/**
 * 第三章《摘星台的琴》：章节入口、节点完整性、分支判断、线索、人物关系、结局、
 * 中途存档续玩、第二章到第三章的进度衔接、旧存档兼容，以及 local / http 契约一致性。
 */
import { describe, expect, it } from 'vitest'
import { createLocalGameApi } from '../api/localGameApi'
import { createHttpGameApi } from '../api/httpGameApi'
import { memoryStore } from '../api/storage'
import type { GameApi, NodeView } from '../api/contract'
import { findStoryChapter, validateChapterGraph } from '../content/story'
import { findMissingAssets } from '../assets/registry'

const CHAPTER = 'game-3'
const CHAPTER_2 = 'game-2'

const setup = (store = memoryStore()) =>
  createLocalGameApi(store, () => '2026-01-01T00:00:00.000Z', () => 'guest-c3')

interface PlayResult {
  node: NodeView
  version: number
  events: { type: string; [key: string]: unknown }[]
  trail: string[]
  ending: { id: string } | null
}

const actionOf = (node: NodeView, choiceId: string) => {
  const choice = node.choices.find((c) => c.id === choiceId)
  if (!choice) throw new Error(`节点 ${node.id} 没有出口 ${choiceId}`)
  return { type: choice.kind === 'next' ? ('continue' as const) : choice.kind, targetId: choice.id }
}

/** 从入口一路推进到 stopAt：只有一个出口时自动前进，出现分支必须由 picks 指定 */
async function playUntil(
  api: GameApi,
  chapterId: string,
  stopAt: string,
  picks: Record<string, string> = {},
): Promise<PlayResult> {
  const nodes = await api.listNodes(chapterId)
  let current = nodes.nodes.find((n) => n.entry)
  if (!current) throw new Error('没有入口节点')
  const visited = new Set<string>()
  const events: PlayResult['events'] = []
  const trail: string[] = [current.id]
  let ending: PlayResult['ending'] = null
  while (current.id !== stopAt) {
    if (visited.has(current.id)) throw new Error(`路径在 ${current.id} 出现循环`)
    visited.add(current.id)
    const pick = picks[current.id]
    const choiceId = pick ?? (current.choices.length === 1 ? current.choices[0].id : undefined)
    if (!choiceId) throw new Error(`节点 ${current.id} 有多个出口，必须指定分支`)
    const result = await api.advance({
      chapterId,
      chapterVersion: nodes.version,
      nodeId: current.id,
      action: actionOf(current, choiceId),
    })
    events.push(...(result.events as PlayResult['events']))
    ending = result.ending
    current = result.node
    trail.push(current.id)
  }
  return { node: current, version: nodes.version, events, trail, ending }
}

/** 从档案当前位置继续推进到结局（续玩 / 读档后使用） */
async function playToEnd(
  api: GameApi,
  chapterId: string,
  picks: Record<string, string> = {},
): Promise<PlayResult> {
  const nodes = await api.listNodes(chapterId)
  const profile = await api.getProfile()
  let current = nodes.nodes.find((n) => n.id === profile.currentNodeId)
  if (!current) throw new Error('档案位置不在本章节点列表中')
  const events: PlayResult['events'] = []
  const trail: string[] = [current.id]
  let ending: PlayResult['ending'] = null
  for (let guard = 0; guard < 200 && current.type !== 'ending'; guard += 1) {
    const pick = picks[current.id]
    const choiceId = pick ?? (current.choices.length === 1 ? current.choices[0].id : undefined)
    if (!choiceId) throw new Error(`节点 ${current.id} 有多个出口，必须指定分支`)
    const result = await api.advance({
      chapterId,
      chapterVersion: nodes.version,
      nodeId: current.id,
      action: actionOf(current, choiceId),
    })
    events.push(...(result.events as PlayResult['events']))
    ending = result.ending
    current = result.node
    trail.push(current.id)
  }
  return { node: current, version: nodes.version, events, trail, ending }
}

/** 第三章分支：正史收束（推开门） */
const PATH_OPEN: Record<string, string> = {
  'c3-tingyu-choice': 'go',
  'c3-ruyi-choice': 'pill',
  'c3-zhaixing-choice': 'touch',
  'c3-zhaixing-choice2': 'what',
  'c3-luofeng-choice': 'north',
  'c3-xuanxiao-choice': 'twelve-years',
  'c3-chengming-choice': 'tell',
  'c3-final-choice': 'open',
}
/** 萧如玉线：决心累计到 2，回望摘星台 */
const PATH_TERRACE: Record<string, string> = { ...PATH_OPEN, 'c3-final-choice': 'terrace' }
/** 落枫山线：警觉累计且玄霄愿意开口 */
const PATH_MOUNTAIN: Record<string, string> = {
  'c3-tingyu-choice': 'ask',
  'c3-ruyi-choice': 'xuanxiao',
  'c3-zhaixing-choice': 'strings',
  'c3-zhaixing-choice2': 'who',
  'c3-luofeng-choice': 'soil',
  'c3-xuanxiao-choice': 'know-me',
  'c3-chengming-choice': 'silent',
  'c3-final-choice': 'mountain',
}
/** 条件不满足：决心不足 2、玄霄没有开口 */
const PATH_BLOCKED: Record<string, string> = {
  'c3-tingyu-choice': 'ask',
  'c3-ruyi-choice': 'pill',
  'c3-zhaixing-choice': 'touch',
  'c3-zhaixing-choice2': 'who',
  'c3-luofeng-choice': 'north',
  'c3-xuanxiao-choice': 'twelve-years',
  'c3-chengming-choice': 'silent',
  'c3-final-choice': 'open',
}
/** 第二章：默认分支（用于衔接测试） */
const CH2_STAY: Record<string, string> = {
  'wake-choice': 'ask',
  'needle-choice': 'needle',
  'maple-choice': 'why-shop',
  'guard-choice': 'reveal',
  crossroad: 'stay',
}
/** 第二章：积累警惕的分支 */
const CH2_NIGHT: Record<string, string> = {
  'wake-choice': 'look',
  'needle-choice': 'press',
  'maple-choice': 'silent',
  'guard-choice': 'hide',
  crossroad: 'night',
}

const CHAPTER_3_CLUES = [
  'clue-qingling-dan',
  'clue-mountain-guard',
  'clue-guqin',
  'clue-altar-stele',
  'clue-xuanxiao-bracer',
  'clue-twelve-years-vision',
  'clue-soul-devour',
  'clue-broken-string',
  'clue-stone-gate',
]

describe('第三章《摘星台的琴》内容', () => {
  it('章节入口：第三章注册为可玩章节，入口节点存在且可从入口开始', async () => {
    const api = setup()
    const chapters = await api.listChapters()
    const third = chapters.find((c) => c.id === CHAPTER)
    expect(third, '章节目录应包含第三章').toBeTruthy()
    expect(third?.playable).toBe(true)
    expect(third?.sourceChapterId).toBe('3')
    expect(third?.coverAssetId).toBe('cover-zhaixing')

    const nodes = await api.listNodes(CHAPTER)
    const entry = nodes.nodes.find((n) => n.entry)
    expect(entry?.id).toBe('c3-open')
    expect(nodes.version).toBe(1)
  })

  it('节点完整性：章节图校验通过、结局齐备、视觉只引用已登记资产', () => {
    const chapter = findStoryChapter(CHAPTER)
    if (!chapter) throw new Error('缺少第三章剧情数据')
    expect(validateChapterGraph(chapter), '章节图校验错误').toEqual([])
    expect(chapter.endings.map((e) => e.code).sort()).toEqual([
      'end-gate-opens',
      'end-qin-echo',
      'end-sealed-terrace',
    ])

    const endings = chapter.nodes.filter((n) => n.type === 'ending')
    expect(endings).toHaveLength(3)
    for (const node of endings) {
      const kinds = (node.effects ?? []).map((e) => e.kind)
      expect(kinds, `结局节点 ${node.code} 缺少完成章节效果`).toContain('complete_chapter')
      expect(kinds, `结局节点 ${node.code} 缺少解锁结局效果`).toContain('unlock_ending')
      expect(node.choices).toEqual([])
    }

    const assetIds: string[] = []
    for (const node of chapter.nodes) {
      const v = node.visual
      if (!v) continue
      for (const id of [v.background, v.illustration, ...(v.characters ?? []).map((c) => c.assetId)]) {
        if (id) assetIds.push(id)
      }
    }
    for (const e of chapter.endings) assetIds.push(e.illustrationAssetId)
    assetIds.push(chapter.coverAssetId)
    expect(assetIds.every((id) => !id.includes('/') && !/\.(svg|webp|png|jpe?g)$/i.test(id))).toBe(true)
    const missing = findMissingAssets(assetIds)
    expect(missing, `缺失或未审核的资产：${missing.join(', ')}`).toEqual([])
  })

  it('古琴与箜篌不混写：第三章只出现古琴，不出现箜篌', () => {
    const chapter = findStoryChapter(CHAPTER)
    if (!chapter) throw new Error('缺少第三章剧情数据')
    const text = chapter.nodes.map((n) => n.text).join('\n')
    expect(text).toContain('古琴')
    expect(text).not.toContain('箜篌')
  })
})

describe('第三章分支与结局', () => {
  it('条件不满足的分支不可用：决心不足、玄霄未开口时两个分支都锁住', async () => {
    const api = setup()
    const final = await playUntil(api, CHAPTER, 'c3-final-choice', PATH_BLOCKED)
    const byId = new Map(final.node.choices.map((c) => [c.id, c]))
    expect(byId.get('open')?.available).toBe(true)
    expect(byId.get('terrace')?.available).toBe(false)
    expect(byId.get('mountain')?.available).toBe(false)

    await expect(
      api.advance({
        chapterId: CHAPTER,
        chapterVersion: final.version,
        nodeId: 'c3-final-choice',
        action: { type: 'choice', targetId: 'mountain' },
      }),
    ).rejects.toThrow()
  })

  it('正史收束：推开门触发结局「琴音已响」并完成章节', async () => {
    const api = setup()
    const end = await playUntil(api, CHAPTER, 'c3-ending-open', PATH_OPEN)
    expect(end.node.type).toBe('ending')
    expect(end.ending?.id).toBe('end-qin-echo')

    const profile = await api.getProfile()
    expect(profile.stats.chaptersCompleted).toBe(1)
    expect(profile.stats.endingsUnlocked).toBe(1)
    expect(await api.listMyEndings()).toEqual(['end-qin-echo'])
  })

  it('萧如玉线：决心累计后解锁结局「封锁」', async () => {
    const api = setup()
    const end = await playUntil(api, CHAPTER, 'c3-ending-terrace', PATH_TERRACE)
    expect(end.node.type).toBe('ending')
    expect(end.ending?.id).toBe('end-sealed-terrace')
    expect((await api.getProfile()).variables.resolve).toBeGreaterThanOrEqual(2)
  })

  it('落枫山线：警觉累计且玄霄开口后解锁结局「石门之前」', async () => {
    const api = setup()
    const end = await playUntil(api, CHAPTER, 'c3-ending-mountain', PATH_MOUNTAIN)
    expect(end.node.type).toBe('ending')
    expect(end.ending?.id).toBe('end-gate-opens')
    const variables = (await api.getProfile()).variables
    expect(variables.caution).toBeGreaterThanOrEqual(2)
    expect(variables.xuanxiao_open).toBeGreaterThanOrEqual(1)
  })

  it('线索正常发放：正史线收齐第三章线索且不重复', async () => {
    const api = setup()
    await playUntil(api, CHAPTER, 'c3-ending-open', PATH_OPEN)
    const profile = await api.getProfile()
    expect(profile.collectedClueIds).toEqual(expect.arrayContaining(CHAPTER_3_CLUES))
    expect(new Set(profile.collectedClueIds).size).toBe(profile.collectedClueIds.length)

    // 再走一遍：线索不重复发放
    await playUntil(api, CHAPTER, 'c3-ending-open', PATH_OPEN)
    const again = await api.getProfile()
    expect(again.collectedClueIds.length).toBe(profile.collectedClueIds.length)
  })

  it('人物关系变化：接过清灵丹时若葵信任 +1', async () => {
    const api = setup()
    const result = await playUntil(api, CHAPTER, 'c3-ruyi-pill', PATH_OPEN)
    const relationship = result.events.find((e) => e.type === 'relationship_changed')
    expect(relationship).toMatchObject({ type: 'relationship_changed', characterId: 'ruokui', kind: 'trust', delta: 1 })
  })

  it('多结局：同一章可重复进入并逐个解锁结局', async () => {
    const api = setup()
    await playUntil(api, CHAPTER, 'c3-ending-open', PATH_OPEN)
    await playUntil(api, CHAPTER, 'c3-ending-terrace', PATH_TERRACE)
    await playUntil(api, CHAPTER, 'c3-ending-mountain', PATH_MOUNTAIN)
    const endings = await api.listMyEndings()
    expect(endings.sort()).toEqual(['end-gate-opens', 'end-qin-echo', 'end-sealed-terrace'])
    expect((await api.getProfile()).stats.chaptersCompleted).toBe(1)
  })
})

describe('第三章存档与续玩', () => {
  it('章节中途存档，读档后从存档位置继续', async () => {
    const api = setup()
    const mid = await playUntil(api, CHAPTER, 'c3-luofeng-altar', PATH_OPEN)
    expect(mid.node.id).toBe('c3-luofeng-altar')

    const save = await api.createSave(1, '祭坛前')
    expect(save.chapterId).toBe(CHAPTER)
    expect(save.nodeId).toBe('c3-luofeng-altar')

    const end = await playToEnd(api, CHAPTER, PATH_OPEN)
    expect(end.node.type).toBe('ending')

    await api.loadSave(1)
    const profile = await api.getProfile()
    expect(profile.currentChapterId).toBe(CHAPTER)
    expect(profile.currentNodeId).toBe('c3-luofeng-altar')

    const resumed = await playToEnd(api, CHAPTER, PATH_OPEN)
    expect(resumed.node.type).toBe('ending')
    expect(resumed.trail[0]).toBe('c3-luofeng-altar')
  })

  it('章节进行中不能从入口重新开始', async () => {
    const api = setup()
    await playUntil(api, CHAPTER, 'c3-ruyi-choice', PATH_OPEN)
    const nodes = await api.listNodes(CHAPTER)
    await expect(
      api.advance({
        chapterId: CHAPTER,
        chapterVersion: nodes.version,
        nodeId: 'c3-open',
        action: { type: 'continue', targetId: 'go' },
      }),
    ).rejects.toThrow()
  })
})

describe('第二章到第三章的进度衔接', () => {
  it('通关第二章后进入第三章：既有线索、结局与完成记录都保留', async () => {
    const api = setup()
    const ch2 = await playUntil(api, CHAPTER_2, 'end-stay', CH2_STAY)
    expect(ch2.node.type).toBe('ending')
    const before = await api.getProfile()
    expect(before.stats.chaptersCompleted).toBe(1)

    const ch3 = await playUntil(api, CHAPTER, 'c3-ending-open', PATH_OPEN)
    expect(ch3.node.type).toBe('ending')

    const after = await api.getProfile()
    expect(after.stats.chaptersCompleted).toBe(2)
    expect(after.collectedClueIds).toEqual(
      expect.arrayContaining(['clue-lingxi-trace', 'clue-half-maple', ...CHAPTER_3_CLUES]),
    )
    expect((await api.listMyEndings()).sort()).toEqual(['end-qin-echo', 'end-ruyi-lamp'])
    expect(new Set(after.collectedClueIds).size).toBe(after.collectedClueIds.length)
  })

  it('第二章积累的警觉延续到第三章：无需在第三章重新积累即可解锁落枫山结局', async () => {
    const veteran = setup()
    await playUntil(veteran, CHAPTER_2, 'end-night', CH2_NIGHT)
    expect((await veteran.getProfile()).variables.caution).toBeGreaterThanOrEqual(2)

    const minimal: Record<string, string> = {
      'c3-tingyu-choice': 'go',
      'c3-ruyi-choice': 'pill',
      'c3-zhaixing-choice': 'touch',
      'c3-zhaixing-choice2': 'what',
      'c3-luofeng-choice': 'north',
      'c3-xuanxiao-choice': 'know-me',
      'c3-chengming-choice': 'tell',
      'c3-final-choice': 'mountain',
    }
    const end = await playUntil(veteran, CHAPTER, 'c3-ending-mountain', minimal)
    expect(end.ending?.id).toBe('end-gate-opens')

    // 全新档案走同样的选择：警觉不足，落枫山结局仍然锁住
    const fresh = setup()
    const blocked = await playUntil(fresh, CHAPTER, 'c3-final-choice', minimal)
    expect(blocked.node.choices.find((c) => c.id === 'mountain')?.available).toBe(false)
  })
})

describe('旧存档兼容', () => {
  it('第三章加入之前写入的档案仍可读取，并可进入第三章', async () => {
    const store = memoryStore()
    // 第三章加入之前写入的会话与档案：数据键按游客 id 分域
    store.setItem('qf-game:guest-id', 'guest-old')
    store.setItem('qf-game:guest-created-at', '2026-01-01T00:00:00.000Z')
    store.setItem(
      'qf-game:guest-old:profile',
      JSON.stringify({
        guestId: 'guest-old',
        currentChapterId: 'game-2',
        currentNodeId: 'crossroad',
        variables: { caution: 1, wounded: true },
        collectedClueIds: ['clue-half-maple', 'clue-lingxi-trace'],
        stats: { cluesCollected: 2, endingsUnlocked: 0, chaptersCompleted: 0 },
        updatedAt: '2026-01-01T00:00:00.000Z',
      }),
    )

    const api = createLocalGameApi(store, () => '2026-02-01T00:00:00.000Z', () => 'guest-new')
    const profile = await api.getProfile()
    expect(profile.guestId).toBe('guest-old')
    expect(profile.currentChapterId).toBe('game-2')
    expect(profile.collectedClueIds).toEqual(['clue-half-maple', 'clue-lingxi-trace'])
    expect(profile.variables.caution).toBe(1)

    const chapters = await api.listChapters()
    expect(chapters.find((c) => c.id === CHAPTER)?.playable).toBe(true)

    const end = await playUntil(api, CHAPTER, 'c3-ending-open', PATH_OPEN)
    expect(end.node.type).toBe('ending')
    const after = await api.getProfile()
    expect(after.collectedClueIds).toEqual(expect.arrayContaining(['clue-half-maple', 'clue-lingxi-trace']))
    expect(after.stats.chaptersCompleted).toBe(1)
  })

  it('旧存档槽位仍可读取，且读取后位置回到存档点', async () => {
    const store = memoryStore()
    const first = createLocalGameApi(store, () => '2026-01-01T00:00:00.000Z', () => 'guest-save')
    await playUntil(first, CHAPTER, 'c3-zhaixing-unveil', PATH_OPEN)
    await first.createSave(2, '掀开白布之前')

    const second = createLocalGameApi(store, () => '2026-01-02T00:00:00.000Z', () => 'guest-other')
    const saves = await second.listSaves()
    expect(saves.map((s) => s.slot)).toEqual([2])
    const loaded = await second.loadSave(2)
    expect(loaded.nodeId).toBe('c3-zhaixing-unveil')
    expect((await second.getProfile()).currentNodeId).toBe('c3-zhaixing-unveil')
  })
})

describe('local / http 契约一致', () => {
  it('两套实现返回的节点视图字段一致，结局节点都带 endingId', async () => {
    const local = setup()
    const localNodes = await local.listNodes(CHAPTER)
    const localEnding = localNodes.nodes.find((n) => n.type === 'ending')
    if (!localEnding) throw new Error('缺少结局节点')
    expect(localEnding.endingId).toBeTruthy()

    const payload = { chapterId: CHAPTER, version: 1, nodes: [localEnding] }
    const http = createHttpGameApi({
      baseUrl: 'https://api.example.com',
      fetchImpl: (async () =>
        new Response(JSON.stringify(payload), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })) as typeof fetch,
    })
    expect(http.mode).toBe('http')

    const httpNodes = await http.listNodes(CHAPTER)
    expect(httpNodes.chapterId).toBe(CHAPTER)
    expect(httpNodes.version).toBe(1)
    const node = httpNodes.nodes[0]
    expect(Object.keys(node).sort()).toEqual(Object.keys(localEnding).sort())
    expect(node.endingId).toBe(localEnding.endingId)
  })
})
