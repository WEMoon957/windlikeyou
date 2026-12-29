import { describe, expect, it } from 'vitest'
import type { NodeView } from '../../api/contract'
import { validateChapterGraph } from '../../content/story'
import type { StoryChapterData } from '../../content/story/types'
import { battleConfigFor, resolveBattleConfig } from '../resolve'
import type { BattleConfig } from '../types'

const battle: BattleConfig = {
  id: 'duel',
  title: '试招',
  backgroundAssetId: 'bg-luofeng-night',
  player: { name: '甲', hp: 100 },
  enemy: { name: '乙', hp: 100 },
  previewAccuracy: 0.5,
  maxRounds: 6,
  outcomes: { win: 'win', lose: 'lose' },
}

const makeChapter = (patch: (chapter: StoryChapterData) => void = () => undefined): StoryChapterData => {
  const chapter: StoryChapterData = {
    code: 'game-x',
    number: '测试',
    title: '测试',
    sourceChapterId: '2',
    coverAssetId: 'cover-wusheng',
    summary: '',
    note: '',
    version: 3,
    entry: 'duel',
    nodes: [
      {
        code: 'duel',
        type: 'narration',
        origin: 'original',
        text: '拔剑。',
        entry: true,
        battle,
        choices: [
          { code: 'win', kind: 'choice', label: '击退', target: 'after' },
          { code: 'lose', kind: 'choice', label: '退走', target: 'after' },
        ],
      },
      { code: 'after', type: 'narration', origin: 'canon', text: '之后。', choices: [{ code: 'go', kind: 'next', label: '继续', target: 'end' }] },
      { code: 'end', type: 'ending', origin: 'canon', text: '结局。', choices: [], effects: [{ kind: 'unlock_ending', subject: 'end-x' }] },
    ],
    endings: [{ code: 'end-x', title: '结局', kind: '原创分支', description: '', illustrationAssetId: 'ending-ruyi-lamp' }],
  }
  patch(chapter)
  return chapter
}

const nodeView = (patch: (node: NodeView) => void = () => undefined): NodeView => {
  const node: NodeView = {
    id: 'duel',
    type: 'narration',
    speaker: null,
    sceneId: null,
    text: '拔剑。',
    choices: [
      { id: 'win', kind: 'choice', label: '击退', available: true, target: 'after' },
      { id: 'lose', kind: 'choice', label: '退走', available: true, target: 'after' },
    ],
  }
  patch(node)
  return node
}

describe('对决配置解析', () => {
  it('合法的对决节点通过静态校验，并能解析出配置', () => {
    const chapter = makeChapter()
    expect(validateChapterGraph(chapter)).toEqual([])
    expect(battleConfigFor(chapter, nodeView())).toBe(battle)
  })

  it('没有 battle 的节点不是对决', () => {
    const chapter = makeChapter((c) => {
      delete c.nodes[0].battle
    })
    expect(battleConfigFor(chapter, nodeView())).toBeNull()
  })

  it('服务端没有下发结果选项时退化成普通节点', () => {
    const chapter = makeChapter()
    const node = nodeView((n) => {
      n.choices = n.choices.filter((c) => c.id !== 'lose')
    })
    expect(battleConfigFor(chapter, node)).toBeNull()
  })

  it('结果选项当前不可用时退化成普通节点', () => {
    const chapter = makeChapter()
    const node = nodeView((n) => {
      n.choices[0].available = false
    })
    expect(battleConfigFor(chapter, node)).toBeNull()
  })

  it('结果选项是 next 时退化成普通节点', () => {
    const chapter = makeChapter((c) => {
      c.nodes[0].choices[1].kind = 'next'
    })
    expect(battleConfigFor(chapter, nodeView())).toBeNull()
  })

  it('结果选项或目标节点带条件：静态校验报错，运行时退化', () => {
    const onChoice = makeChapter((c) => {
      c.nodes[0].choices[0].conditions = [{ kind: 'variable', subject: 'x', operator: 'eq', value: 1 }]
    })
    expect(validateChapterGraph(onChoice).join('\n')).toContain('不能带条件')
    expect(battleConfigFor(onChoice, nodeView())).toBeNull()

    const onTarget = makeChapter((c) => {
      c.nodes[1].conditions = [{ kind: 'variable', subject: 'x', operator: 'eq', value: 1 }]
    })
    expect(validateChapterGraph(onTarget).join('\n')).toContain('目标节点 after 不能带条件')
    expect(battleConfigFor(onTarget, nodeView())).toBeNull()
  })

  it('数值越界：静态校验报错', () => {
    const chapter = makeChapter((c) => {
      if (c.nodes[0].battle) c.nodes[0].battle = { ...c.nodes[0].battle, previewAccuracy: 1.5, maxRounds: 0, player: { name: '甲', hp: 0 } }
    })
    const errors = validateChapterGraph(chapter).join('\n')
    expect(errors).toContain('预告准确率')
    expect(errors).toContain('回合上限')
    expect(errors).toContain('玩家气血')
  })

  it('胜负指向同一个选项：静态校验报错，运行时退化', () => {
    const chapter = makeChapter((c) => {
      if (c.nodes[0].battle) c.nodes[0].battle = { ...c.nodes[0].battle, outcomes: { win: 'win', lose: 'win' } }
    })
    expect(validateChapterGraph(chapter).join('\n')).toContain('同一个选项')
    expect(battleConfigFor(chapter, nodeView())).toBeNull()
  })

  it('章节版本与服务端不一致时不做对决（内嵌配置可能已过期）', () => {
    const chapter = makeChapter()
    // 真实章节里没有 battle：版本一致时返回 null，版本不一致同样返回 null
    expect(resolveBattleConfig({ chapterId: 'game-2', chapterVersion: 1, node: nodeView() })).toBeNull()
    expect(resolveBattleConfig({ chapterId: 'game-2', chapterVersion: 99, node: nodeView() })).toBeNull()
    expect(resolveBattleConfig({ chapterId: 'game-none', chapterVersion: 1, node: nodeView() })).toBeNull()
    // 章节数据的 code 与 id 不同时按 id 查不到，同样退化
    expect(battleConfigFor(chapter, nodeView((n) => { n.id = 'other' }))).toBeNull()
  })
})
