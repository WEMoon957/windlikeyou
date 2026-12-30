/**
 * 剧情内容数据结构（数据驱动）：Story → Chapter → Scene → Node → Choice → Condition → Effect。
 * 前端本地引擎与后端种子共用同一份数据模块，剧情内容与游戏程序分离。
 */
import type { BattleConfig } from '../../battle/types'

export type StoryOrigin = 'canon' | 'original'

export type NodeType = 'narration' | 'dialogue' | 'scene' | 'choice' | 'clue' | 'chapter_end' | 'ending'

export type ConditionKind = 'variable' | 'has_clue' | 'relationship' | 'chapter_completed' | 'has_skill'
export type CompareOperator = 'eq' | 'ne' | 'gt' | 'gte' | 'lt' | 'lte'

export type EffectKind =
  | 'set_variable'
  | 'add_variable'
  | 'grant_clue'
  | 'change_relationship'
  | 'unlock_ending'
  | 'complete_chapter'
  | 'unlock_skill'
  | 'grant_resource'

export interface StoryCondition {
  kind: ConditionKind
  subject: string
  operator: CompareOperator
  value: unknown
}

export interface StoryEffect {
  kind: EffectKind
  subject: string
  value?: unknown
}

export type SpritePosition = 'left' | 'center' | 'right'

/** 节点视觉表现：全部通过 assetId 引用，不出现文件路径 */
export interface NodeCharacterVisual {
  characterId: string
  assetId: string
  position: SpritePosition
  /** 当前说话者高亮，其余人物压暗 */
  speaking?: boolean
}

export interface NodeVisual {
  background?: string
  illustration?: string
  characters?: NodeCharacterVisual[]
  transition?: 'cut' | 'fade' | 'dissolve'
  /** 背景压暗（用于突出插画或对话框） */
  dim?: boolean
}

export interface StoryChoice {
  code: string
  kind: 'choice' | 'next' | 'interact'
  label: string
  target: string
  origin?: StoryOrigin
  conditions?: StoryCondition[]
  effects?: StoryEffect[]
}

export interface StoryNode {
  code: string
  type: NodeType
  text: string
  origin: StoryOrigin
  speaker?: string
  sceneId?: string
  entry?: boolean
  visual?: NodeVisual
  conditions?: StoryCondition[]
  effects?: StoryEffect[]
  choices: StoryChoice[]
  /**
   * 回合指令对决：节点带 battle 时，播放器渲染对决而不是普通选项。
   * 胜负对应 outcomes 指向的本节点两个普通选项（服务端照常校验并写状态）。
   */
  battle?: BattleConfig
}

export interface StoryEndingData {
  code: string
  title: string
  kind: string
  description: string
  illustrationAssetId: string
}

export interface StoryChapterData {
  code: string
  number: string
  title: string
  sourceChapterId: string
  coverAssetId: string
  summary: string
  note: string
  version: number
  /** 章节解锁条件（全部满足才可进入） */
  unlock?: StoryCondition[]
  entry: string
  nodes: StoryNode[]
  endings: StoryEndingData[]
}
