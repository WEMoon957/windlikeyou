/**
 * 回合指令对决的数据结构。
 *
 * BattleConfig 写在剧情节点上（content/story/types.ts 的 StoryNode.battle）；
 * 规则与状态机在 rules.ts / machine.ts；界面与舞台只负责演出。
 */

/** 三招循环克制：攻破守、守克攻、破克守 */
export type BasicMove = 'attack' | 'guard' | 'break'
/** 绝技：气势蓄满后可用，用掉即清空气势 */
export type MoveId = BasicMove | 'ultimate'

export type Side = 'player' | 'enemy'

export interface BattleFighterConfig {
  /** 显示名 */
  name: string
  /** 初始气血 */
  hp: number
  /** 立绘 assetId：必须是已审核的具名角色资产；缺省时舞台用程序化剪影 */
  assetId?: string
  /** 立绘水平翻转：立绘默认面朝左，站在左侧的一方需要翻转面朝右 */
  flip?: boolean
}

export interface BattleConfig {
  /** 战斗 id：只用于调试与日志，不参与规则 */
  id: string
  title: string
  /** 舞台背景 assetId */
  backgroundAssetId: string
  /** 背景构图焦点（0–1）：竖屏裁切时围绕它取景，缺省居中 */
  backgroundFocus?: { x: number; y: number }
  player: BattleFighterConfig
  /** 对手：只有显示名与数值，不得出现任何指向身份的信息（伏击者身份尚未公开） */
  enemy: BattleFighterConfig
  /** 意图预告的准确率（0–1）；预告是虚招时，在另外两招里随机 */
  previewAccuracy: number
  /** 回合上限；届满未分胜负先比气血、再比气势，仍平则进入突然死亡 */
  maxRounds: number
  /** 胜 / 负 分别对应本节点的哪个选项 code */
  outcomes: { win: string; lose: string }
}

export interface FighterState {
  hp: number
  maxHp: number
  momentum: number
}

/** 一回合交手的结算 */
export interface ClashOutcome {
  /** 赢下这一回合的一方；拼刀、硬拼、对峙时为 none */
  winner: Side | 'none'
  damageToPlayer: number
  damageToEnemy: number
  /** 结算后的气势 */
  playerMomentum: number
  enemyMomentum: number
  /** 绝技被对方格挡 */
  parried: boolean
  /** 这一回合的绝技出自哪一方（双方对轰时为 both） */
  ultimate: 'player' | 'enemy' | 'both' | null
}

export type BattleStatus = 'ongoing' | 'won' | 'lost'

/** 敌方本回合的出招计划：实际出招 + 给玩家看的意图预告 */
export interface EnemyPlan {
  move: MoveId
  preview: MoveId
  /** 玩家连续两回合出同一招：敌方这一回合会针对它 */
  read: boolean
  /** 推进后的随机数状态 */
  rng: number
}
