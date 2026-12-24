import { describe, expect, it } from 'vitest'
import { createLocalGameApi } from '../api/localGameApi'
import { memoryStore } from '../api/storage'
import type { GameApi, NodeView } from '../api/contract'
import { findStoryChapter, storyChapters, validateChapterGraph } from '../content/story'
import { findMissingAssets, listAssets } from '../assets/registry'

const CHAPTER = 'game-2'

const setup = () => createLocalGameApi(memoryStore(), () => '2026-01-01T00:00:00.000Z', () => 'guest-story')

const advance = (api: GameApi, version: number, node: NodeView, choiceId: string) => {
  const choice = node.choices.find((c) => c.id === choiceId)
  if (!choice) throw new Error(`节点 ${node.id} 没有出口 ${choiceId}`)
  return api.advance({
    chapterId: CHAPTER,
    chapterVersion: version,
    nodeId: node.id,
    action: { type: choice.kind === 'next' ? 'continue' : choice.kind, targetId: choice.id },
  })
}

/**
 * 从入口自动推进到 stopAt：只有一个出口时自动前进；
 * 出现分支时必须由 picks 指定（未指定即视为测试写错）。
 */
async function playUntil(api: GameApi, stopAt: string, picks: Record<string, string> = {}): Promise<NodeView> {
  const nodes = await api.listNodes(CHAPTER)
  let current = nodes.nodes.find((n) => n.entry)
  if (!current) throw new Error('没有入口节点')
  const visited = new Set<string>()
  while (current.id !== stopAt) {
    if (visited.has(current.id)) throw new Error(`路径在 ${current.id} 出现循环`)
    visited.add(current.id)
    const pick: string | undefined = picks[current.id]
    const choiceId: string | undefined = pick ?? (current.choices.length === 1 ? current.choices[0].id : undefined)
    if (!choiceId) throw new Error(`节点 ${current.id} 有多个出口，必须指定分支`)
    current = (await advance(api, nodes.version, current, choiceId)).node
  }
  return current
}

const PATH_STAY = { 'wake-choice': 'ask', 'needle-choice': 'needle', 'maple-choice': 'why-shop', 'guard-choice': 'reveal' }
const PATH_NIGHT = { 'wake-choice': 'look', 'needle-choice': 'press', 'maple-choice': 'silent', 'guard-choice': 'hide' }

describe('剧情内容与资产', () => {
  it('章节图通过静态校验：入口存在、出口有效、节点全部可达', () => {
    for (const chapter of storyChapters) {
      expect(validateChapterGraph(chapter), `${chapter.code} 校验错误`).toEqual([])
    }
  })

  it('正史与原创分支分开标记，原创内容只出现在分支与结局', () => {
    const chapter = findStoryChapter(CHAPTER)
    if (!chapter) throw new Error('缺少章节')
    const origins = new Set(chapter.nodes.map((n) => n.origin))
    expect(origins.has('canon')).toBe(true)
    expect(origins.has('original')).toBe(true)
    for (const node of chapter.nodes.filter((n) => n.origin === 'original')) {
      expect(['narration', 'dialogue', 'choice', 'ending']).toContain(node.type)
    }
  })

  it('节点引用的资产全部已登记且通过审核（图片缺失检测）', () => {
    const ids: string[] = []
    for (const chapter of storyChapters) {
      ids.push(chapter.coverAssetId)
      for (const node of chapter.nodes) {
        const v = node.visual
        if (!v) continue
        for (const id of [v.background, v.illustration, ...(v.characters ?? []).map((c) => c.assetId)]) {
          if (id) ids.push(id)
        }
      }
      for (const ending of chapter.endings) ids.push(ending.illustrationAssetId)
    }
    const missing = findMissingAssets(ids.filter((id): id is string => !!id))
    expect(missing, `缺失或未审核的资产：${missing.join(', ')}`).toEqual([])
  })

  it('资产清单里的文件路径都落在统一目录下', () => {
    for (const a of listAssets()) {
      expect(a.filePath.startsWith('game-assets/') || a.filePath.startsWith('images/')).toBe(true)
      expect(a.width).toBeGreaterThan(0)
      expect(a.height).toBeGreaterThan(0)
    }
  })
})

describe('《无声之城》可玩流程', () => {
  it('从入口一路走到「如意坊的灯」：线索、变量、章节完成与结局', async () => {
    const api = setup()
    const end = await playUntil(api, 'end-stay', { ...PATH_STAY, crossroad: 'stay' })
    expect(end.type).toBe('ending')

    const profile = await api.getProfile()
    expect(profile.currentNodeId).toBe('end-stay')
    expect(profile.stats.chaptersCompleted).toBe(1)
    expect(profile.stats.endingsUnlocked).toBe(1)
    expect(profile.collectedClueIds).toEqual(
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
    expect(profile.variables.wounded).toBe(true)
    expect(profile.variables.ruokui_trust).toBeGreaterThan(0)
  })

  it('结局节点自带结局 id：续玩落在结局节点时据此还原结局卡片', async () => {
    const api = setup()
    const end = await playUntil(api, 'end-stay', { ...PATH_STAY, crossroad: 'stay' })
    expect(end.endingId).toBe('end-ruyi-lamp')

    const endings = await api.listEndings()
    const summary = endings.find((e) => e.id === end.endingId)
    expect(summary, '结局 id 必须能在已发布结局清单里找到').toBeTruthy()
    expect(summary?.title).toBeTruthy()

    const nodes = await api.listNodes(CHAPTER)
    for (const node of nodes.nodes) {
      if (node.type === 'ending') {
        expect(node.endingId, `结局节点 ${node.id} 缺少 endingId`).toBeTruthy()
      } else {
        expect(node.endingId, `非结局节点 ${node.id} 不应带 endingId`).toBeUndefined()
      }
    }
    expect(
      nodes.nodes
        .filter((n) => n.type === 'ending')
        .map((n) => n.endingId)
        .sort(),
    ).toEqual(['end-night-luofeng', 'end-palace-return', 'end-ruyi-lamp'])
  })

  it('条件不满足的分支不可用：未积累警惕时不能夜探落枫山', async () => {
    const api = setup()
    const crossroad = await playUntil(api, 'crossroad', PATH_STAY)
    expect(crossroad.choices.find((c) => c.id === 'night')?.available).toBe(false)

    const nodes = await api.listNodes(CHAPTER)
    await expect(advance(api, nodes.version, crossroad, 'night')).rejects.toThrow()
  })

  it('满足条件后夜探分支可用，并解锁第三个结局', async () => {
    const api = setup()
    const crossroad = await playUntil(api, 'crossroad', PATH_NIGHT)
    expect(crossroad.choices.find((c) => c.id === 'night')?.available).toBe(true)

    const nodes = await api.listNodes(CHAPTER)
    const result = await advance(api, nodes.version, crossroad, 'night')
    expect(result.node.id).toBe('end-night')
    expect(result.chapterCompleted).toBe(true)
    expect(result.ending?.id).toBe('end-night-luofeng')

    const profile = await api.getProfile()
    expect(profile.variables.caution).toBeGreaterThanOrEqual(2)
    expect(profile.stats.endingsUnlocked).toBe(1)
  })

  it('多结局：同一章可以再次进入并解锁另一个结局，线索不重复发放', async () => {
    const api = setup()
    await playUntil(api, 'end-stay', { ...PATH_STAY, crossroad: 'stay' })
    const nodes = await api.listNodes(CHAPTER)
    expect(nodes.nodes.find((n) => n.entry)?.id).toBe('open-panorama')

    await playUntil(api, 'end-return', { ...PATH_STAY, crossroad: 'return' })
    const profile = await api.getProfile()
    expect(profile.stats.endingsUnlocked).toBe(2)
    expect(profile.stats.chaptersCompleted).toBe(1)
    expect(new Set(profile.collectedClueIds).size).toBe(profile.collectedClueIds.length)
  })

  it('章节进行中不能从入口重新开始', async () => {
    const api = setup()
    await playUntil(api, 'ambush-2')
    const nodes = await api.listNodes(CHAPTER)
    const entry = nodes.nodes.find((n) => n.entry)
    if (!entry) throw new Error('没有入口节点')
    await expect(advance(api, nodes.version, entry, 'go')).rejects.toThrow()
  })

  it('不能跳到不可达节点，也不能提交不属于该节点的动作', async () => {
    const api = setup()
    const nodes = await api.listNodes(CHAPTER)
    // 尚未开始：入口可达，但跨到中段节点属于跳关
    await expect(
      api.advance({
        chapterId: CHAPTER,
        chapterVersion: nodes.version,
        nodeId: 'crossroad',
        action: { type: 'choice', targetId: 'stay' },
      }),
    ).rejects.toThrow()
    // 入口节点没有 stay 出口
    await expect(
      api.advance({
        chapterId: CHAPTER,
        chapterVersion: nodes.version,
        nodeId: 'open-panorama',
        action: { type: 'choice', targetId: 'stay' },
      }),
    ).rejects.toThrow()
    // 章节版本不匹配
    await expect(
      api.advance({
        chapterId: CHAPTER,
        chapterVersion: nodes.version + 1,
        nodeId: 'open-panorama',
        action: { type: 'continue', targetId: 'go' },
      }),
    ).rejects.toThrow()
  })

  it('节点视图携带视觉配置（assetId），不出现图片路径', async () => {
    const api = setup()
    const nodes = await api.listNodes(CHAPTER)
    const withVisual = nodes.nodes.filter((n) => n.visual)
    expect(withVisual.length).toBeGreaterThan(20)
    for (const node of withVisual) {
      const v = node.visual ?? {}
      for (const id of [v.background, v.illustration, ...(v.characters ?? []).map((c) => c.assetId)]) {
        if (!id) continue
        expect(id).not.toMatch(/\.(svg|webp|png|jpg)$/)
      }
    }
    const multi = withVisual.filter((n) => (n.visual?.characters?.length ?? 0) > 1)
    expect(multi.length).toBeGreaterThan(0)
  })
})
