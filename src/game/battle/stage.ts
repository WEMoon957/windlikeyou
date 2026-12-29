/**
 * 舞台（2D / 3D）共用的类型、节奏与演出计划。
 * 舞台只负责演出：按 beat.id 重播一次交手，不持有任何规则状态。
 */
import type { ComponentType } from 'react'
import { hasWebGL, prefersReducedMotion } from '../../lib/webgl'
import type { BattleConfig, ClashOutcome, MoveId } from './types'

/** 一次出招的演出数据 */
export interface BattleBeat {
  /** 每次出招都不同：舞台据此重播动画 */
  id: number
  playerMove: MoveId
  enemyMove: MoveId
  clash: ClashOutcome
}

export type BeatKind = 'idle' | 'player-hit' | 'enemy-hit' | 'clash' | 'standoff'

export function beatKind(beat: BattleBeat | null): BeatKind {
  if (!beat) return 'idle'
  const { clash } = beat
  if (clash.winner === 'player') return 'player-hit'
  if (clash.winner === 'enemy') return 'enemy-hit'
  if (clash.damageToPlayer > 0 || clash.damageToEnemy > 0) return 'clash'
  return 'standoff'
}

/** 演出节奏（毫秒）：命中时刻 / 演完时刻；要求减少动效时用短节奏 */
export const PACE = {
  full: { impact: 520, done: 1320 },
  reduced: { impact: 80, done: 360 },
} as const

/** 命中后的定格时长（毫秒）：让受击看得清 */
export const HIT_STOP = 90

export interface MoveMotion {
  /** 前冲幅度（1 = 标准） */
  lunge: number
  /** 蓄势时的上提 */
  rise: number
  /** 前倾 */
  lean: number
  /** 命中时的镜头震动 */
  shake: number
}

/** 每招的动作幅度：抢攻快而浅，破防慢而重，绝技最大，格挡只上前半步 */
export function moveMotion(move: MoveId): MoveMotion {
  switch (move) {
    case 'attack':
      return { lunge: 0.8, rise: 0, lean: 0.1, shake: 0.07 }
    case 'guard':
      return { lunge: 0.22, rise: 0, lean: -0.04, shake: 0.05 }
    case 'break':
      return { lunge: 1.05, rise: 0.28, lean: 0.2, shake: 0.11 }
    case 'ultimate':
      return { lunge: 1.3, rise: 0.36, lean: 0.16, shake: 0.16 }
  }
}

export type FxType = 'streak' | 'crescent' | 'ward' | 'shock' | 'burst' | 'flash'
export type FxSide = 'player' | 'enemy'

/** 一个特效事件 */
export interface FxEvent {
  type: FxType
  /** 相对出招开始的触发时刻（毫秒） */
  at: number
  /** 落在谁的画面位置 */
  where: FxSide | 'mid'
  /** 出手方：决定颜色与方向 */
  by: FxSide | 'both'
  /** heavy = 重击 / parry = 格挡成功 / broken = 守势被破 */
  variant?: 'heavy' | 'parry' | 'broken'
}

/**
 * 一次交手的特效计划（纯函数，2D 与 3D 舞台共用）：
 * - 抢攻：一道平直的刀光 + 命中火花；
 * - 格挡：起手亮出护身气罩；挡下时气罩迸开并反击，被破时气罩碎裂；
 * - 破防：一记自上而下的重斩 + 落地冲击波；
 * - 绝技：三连斩 + 冲击波 + 强闪光；
 * - 拼刀 / 硬拼：双方刀光在中点相交 + 火花；守对守：两道气罩对峙，气浪荡开。
 */
export function planFx(beat: BattleBeat): FxEvent[] {
  const events: FxEvent[] = []
  const { clash, playerMove, enemyMove } = beat
  const impact = PACE.full.impact
  const add = (type: FxType, at: number, where: FxSide | 'mid', by: FxSide | 'both', variant?: FxEvent['variant']): void => {
    events.push({ type, at, where, by, ...(variant ? { variant } : {}) })
  }

  if (playerMove === 'guard') add('ward', 120, 'player', 'player')
  if (enemyMove === 'guard') add('ward', 120, 'enemy', 'enemy')

  if (clash.winner === 'none') {
    if (playerMove === 'guard' && enemyMove === 'guard') {
      add('burst', impact, 'mid', 'both')
      return events
    }
    const heavy = playerMove !== 'attack'
    add(heavy ? 'crescent' : 'streak', impact - 70, 'mid', 'player', heavy ? 'heavy' : undefined)
    add(heavy ? 'crescent' : 'streak', impact - 70, 'mid', 'enemy', heavy ? 'heavy' : undefined)
    add('burst', impact, 'mid', 'both', heavy ? 'heavy' : undefined)
    add('flash', impact, 'mid', 'both', heavy ? 'heavy' : undefined)
    return events
  }

  const attacker: FxSide = clash.winner === 'player' ? 'player' : 'enemy'
  const target: FxSide = attacker === 'player' ? 'enemy' : 'player'
  const move = attacker === 'player' ? playerMove : enemyMove
  const targetMove = attacker === 'player' ? enemyMove : playerMove

  if (move === 'attack') {
    add('streak', impact - 60, target, attacker)
    add('burst', impact, target, attacker)
    add('flash', impact, target, attacker)
  } else if (move === 'guard') {
    add('burst', impact, target, attacker, 'parry')
    add('streak', impact + 40, target, attacker)
    add('flash', impact, target, attacker)
  } else if (move === 'break') {
    add('crescent', impact - 90, target, attacker, 'heavy')
    add('shock', impact, target, attacker, 'heavy')
    add('burst', impact, target, attacker, 'heavy')
    add('flash', impact, target, attacker, 'heavy')
  } else {
    add('crescent', impact - 220, target, attacker, 'heavy')
    add('crescent', impact - 120, target, attacker)
    add('streak', impact - 40, target, attacker)
    add('shock', impact, target, attacker, 'heavy')
    add('burst', impact, target, attacker, 'heavy')
    add('flash', impact, target, attacker, 'heavy')
  }
  if (targetMove === 'guard') add('burst', impact, target, target, 'broken')
  return events
}

export interface BattleStageProps {
  config: BattleConfig
  /** 当前演出的交手；null 表示待机 */
  beat: BattleBeat | null
  /** 3D 舞台不可用（初始化失败 / 上下文丢失）时通知外壳退回 2D */
  onError?: () => void
}

export type BattleStageComponent = ComponentType<BattleStageProps>

/** 3D 舞台的启用条件：WebGL 可用且未要求减少动效（移动端同样启用，失败有 2D 兜底） */
export const canUseBattle3D = (): boolean => hasWebGL() && !prefersReducedMotion()

export { prefersReducedMotion }
