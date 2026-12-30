import type { StoryChapterData, StoryNode } from './types'
import { wushengChapter } from './wusheng'
import { zhaixingChapter } from './zhaiXing'

/** 已发布剧情章节（数据驱动：新增章节只需追加数据，不改引擎与界面） */
export const storyChapters: StoryChapterData[] = [wushengChapter, zhaixingChapter]

export const findStoryChapter = (code: string | undefined): StoryChapterData | undefined =>
  storyChapters.find((c) => c.code === code)

export const getStoryNode = (chapter: StoryChapterData, code: string): StoryNode | undefined =>
  chapter.nodes.find((n) => n.code === code)

const CONDITION_KINDS = new Set(['variable', 'has_clue', 'relationship', 'chapter_completed', 'has_skill'])
const EFFECT_KINDS = new Set([
  'set_variable',
  'add_variable',
  'grant_clue',
  'change_relationship',
  'unlock_ending',
  'complete_chapter',
  'unlock_skill',
  'grant_resource',
])

/**
 * 对决节点的静态校验：胜负选项必须成对存在、可用（无条件）、目标节点也无条件，数值在合法范围内。
 * 任何一条不满足，播放器都会把节点退化成普通选项，校验在这里先拦下。
 */
function validateBattle(node: StoryNode, byCode: Map<string, StoryNode>): string[] {
  const errors: string[] = []
  const battle = node.battle
  if (!battle) return errors
  const { win, lose } = battle.outcomes
  if (win === lose) errors.push(`节点 ${node.code} 的对决胜负指向同一个选项 ${win}`)
  for (const code of [win, lose]) {
    const choice = node.choices.find((c) => c.code === code)
    if (!choice) {
      errors.push(`节点 ${node.code} 的对决结果选项 ${code} 不存在`)
      continue
    }
    if (choice.kind === 'next') errors.push(`节点 ${node.code} 的对决结果选项 ${code} 不能是 next`)
    if ((choice.conditions ?? []).length > 0) errors.push(`节点 ${node.code} 的对决结果选项 ${code} 不能带条件`)
    const target = byCode.get(choice.target)
    if (target && (target.conditions ?? []).length > 0) {
      errors.push(`节点 ${node.code} 的对决结果选项 ${code} 的目标节点 ${target.code} 不能带条件`)
    }
  }
  if (!(battle.previewAccuracy >= 0 && battle.previewAccuracy <= 1)) {
    errors.push(`节点 ${node.code} 的对决预告准确率必须在 0–1 之间`)
  }
  if (!Number.isInteger(battle.maxRounds) || battle.maxRounds < 1) {
    errors.push(`节点 ${node.code} 的对决回合上限必须是正整数`)
  }
  for (const [who, hp] of [
    ['玩家', battle.player.hp],
    ['对手', battle.enemy.hp],
  ] as const) {
    if (!Number.isFinite(hp) || hp < 1) errors.push(`节点 ${node.code} 的对决${who}气血必须大于 0`)
  }
  return errors
}

/**
 * 章节图静态校验：入口存在、出口指向本章节点、节点全部可达、终点必须是结局或章节结束。
 * 供测试与后端种子共用，内容写错时在构建期就报错。
 */
export function validateChapterGraph(chapter: StoryChapterData): string[] {
  const errors: string[] = []
  const byCode = new Map<string, StoryNode>()
  for (const node of chapter.nodes) {
    if (byCode.has(node.code)) errors.push(`节点 code 重复：${node.code}`)
    byCode.set(node.code, node)
    for (const c of node.conditions ?? []) {
      if (!CONDITION_KINDS.has(c.kind)) errors.push(`节点 ${node.code} 使用了未知条件类型 ${c.kind}`)
    }
    for (const e of node.effects ?? []) {
      if (!EFFECT_KINDS.has(e.kind)) errors.push(`节点 ${node.code} 使用了未知效果类型 ${e.kind}`)
    }
  }

  const entry = byCode.get(chapter.entry)
  if (!entry) errors.push(`入口节点不存在：${chapter.entry}`)
  else if (!entry.entry) errors.push(`入口节点 ${chapter.entry} 未标记 entry`)

  for (const node of chapter.nodes) {
    for (const choice of node.choices) {
      const target = byCode.get(choice.target)
      if (!target) errors.push(`节点 ${node.code} 的出口 ${choice.code} 指向不存在的节点 ${choice.target}`)
      for (const c of choice.conditions ?? []) {
        if (!CONDITION_KINDS.has(c.kind)) errors.push(`出口 ${node.code}/${choice.code} 使用了未知条件类型 ${c.kind}`)
      }
      for (const e of choice.effects ?? []) {
        if (!EFFECT_KINDS.has(e.kind)) errors.push(`出口 ${node.code}/${choice.code} 使用了未知效果类型 ${e.kind}`)
      }
    }
    if (node.choices.length === 0 && node.type !== 'ending' && node.type !== 'chapter_end') {
      errors.push(`节点 ${node.code} 没有出口，也不是结局节点`)
    }
    if (node.battle) errors.push(...validateBattle(node, byCode))
  }

  // 可达性：从入口广度优先遍历
  const seen = new Set<string>()
  if (entry) {
    const queue = [entry.code]
    while (queue.length > 0) {
      const code = queue.shift() as string
      if (seen.has(code)) continue
      seen.add(code)
      for (const choice of byCode.get(code)?.choices ?? []) {
        if (byCode.has(choice.target)) queue.push(choice.target)
      }
    }
  }
  for (const node of chapter.nodes) {
    if (!seen.has(node.code)) errors.push(`节点 ${node.code} 从入口不可达`)
  }

  return errors
}

export * from './types'
