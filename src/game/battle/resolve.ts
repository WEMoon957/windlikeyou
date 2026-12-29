/**
 * 对决配置的运行时解析与护栏。
 *
 * battle 配置只存在于前后端共用的剧情数据模块里，服务端不下发（不改 advance 协议）。
 * 所以必须用服务端返回的章节版本对齐，并确认两个结果选项真实存在、可用、无条件：
 * 任何一条不满足就返回 null，播放器按普通剧情节点渲染，绝不把玩家卡在战斗里。
 *
 * 待还的技术债：HTTP 模式上线或内容经作者后台发布前，battle 应改为随节点数据下发
 * （DB jsonb → NodeView.battle），客户端只认 node.battle。
 */
import type { NodeView } from '../api/contract'
import { findStoryChapter, getStoryNode } from '../content/story'
import type { StoryChapterData, StoryNode } from '../content/story/types'
import type { BattleConfig } from './types'

const outcomeUsable = (node: NodeView, chapter: StoryChapterData, storyNode: StoryNode, code: string): boolean => {
  // 服务端下发的选项：存在、当前可用、不是「继续」
  const view = node.choices.find((c) => c.id === code)
  if (!view || !view.available || view.kind === 'next') return false
  // 剧情数据里的选项与目标节点：不能带条件，否则赢了也可能走不通
  const choice = storyNode.choices.find((c) => c.code === code)
  if (!choice || choice.kind === 'next' || (choice.conditions ?? []).length > 0) return false
  const target = getStoryNode(chapter, choice.target)
  return !!target && (target.conditions ?? []).length === 0
}

/** 章节数据 + 服务端下发的节点视图 → 对决配置；不满足护栏时为 null */
export function battleConfigFor(chapter: StoryChapterData, node: NodeView): BattleConfig | null {
  const storyNode = getStoryNode(chapter, node.id)
  const battle = storyNode?.battle
  if (!battle) return null
  const { win, lose } = battle.outcomes
  if (win === lose) return null
  if (!outcomeUsable(node, chapter, storyNode, win) || !outcomeUsable(node, chapter, storyNode, lose)) return null
  return battle
}

/** 播放器入口：章节版本必须与服务端一致，否则内嵌配置可能已经过期 */
export function resolveBattleConfig(input: {
  chapterId: string
  chapterVersion: number
  node: NodeView
}): BattleConfig | null {
  const chapter = findStoryChapter(input.chapterId)
  if (!chapter || chapter.version !== input.chapterVersion) return null
  return battleConfigFor(chapter, input.node)
}
