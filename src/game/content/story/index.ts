import type { StoryChapterData, StoryNode } from './types'
import { wushengChapter } from './wusheng'
import { zhaixingChapter } from './zhaiXing'

/** 已发布剧情章节（数据驱动：新增章节只需追加数据，不改引擎与界面） */
export const storyChapters: StoryChapterData[] = [wushengChapter, zhaixingChapter]

export const findStoryChapter = (code: string | undefined): StoryChapterData | undefined =>
  storyChapters.find((c) => c.code === code)

export const getStoryNode = (chapter: StoryChapterData, code: string): StoryNode | undefined =>
  chapter.nodes.find((n) => n.code === code)

const CONDITION_KINDS = new Set(['variable', 'has_clue', 'relationship', 'chapter_completed'])
const EFFECT_KINDS = new Set([
  'set_variable',
  'add_variable',
  'grant_clue',
  'change_relationship',
  'unlock_ending',
  'complete_chapter',
])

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
