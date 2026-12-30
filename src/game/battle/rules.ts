/**
 * 回合指令对决的规则（纯函数）：出招判定、气势、敌方出招与意图预告、胜负。
 *
 * 不依赖 DOM 与 three，界面与舞台只负责演出。数值都收在 DEFAULT_RULES 里，
 * 改动前先用同一套函数跑模拟（胜率、平均回合、绝技使用率），不要凭手感调。
 */
import type {
  BasicMove,
  BattleConfig,
  BattleStatus,
  ClashOutcome,
  EnemyPlan,
  FighterState,
  MoveId,
} from './types'

export const BASIC_MOVES: readonly BasicMove[] = ['attack', 'guard', 'break']

/** 克制关系：攻破守、守克攻、破克守 */
export const BEATS: Record<BasicMove, BasicMove> = { attack: 'break', guard: 'attack', break: 'guard' }
/** 能克制某一招的招式 */
export const COUNTER: Record<BasicMove, BasicMove> = { attack: 'guard', guard: 'break', break: 'attack' }

export interface BattleRules {
  /** 气势上限：蓄满即可施展绝技 */
  maxMomentum: number
  damage: {
    /** 抢攻打断对方的蓄力重击 */
    attackBeatsBreak: number
    /** 格挡后的反击（对普通招式与对绝技是同一个数值） */
    guardBeatsAttack: number
    /** 破开对方的守势 */
    breakBeatsGuard: number
    /** 绝技命中 */
    ultimate: number
    /** 双方绝技对轰，各受 */
    ultimateClash: number
    /** 拼刀：双方各受 */
    attackClash: number
    /** 硬拼：双方各受 */
    breakClash: number
  }
  /** 敌方基础出招权重 */
  enemyWeights: Record<BasicMove, number>
  /** 玩家气势蓄满时，敌方「守」的权重倍率（怕绝技） */
  guardWhenPlayerReady: number
  /** 玩家连续两回合出同一招时，敌方克制招的权重倍率 */
  counterWhenRead: number
  /** 敌方气势蓄满时出杀招的概率（不是必出） */
  enemyUltimateRate: number
  /** 突然死亡最多再打几回合；仍未分胜负判玩家负 */
  suddenDeathRounds: number
}

export const DEFAULT_RULES: BattleRules = {
  maxMomentum: 2,
  damage: {
    attackBeatsBreak: 30,
    guardBeatsAttack: 24,
    breakBeatsGuard: 36,
    ultimate: 50,
    ultimateClash: 25,
    attackClash: 14,
    breakClash: 20,
  },
  enemyWeights: { attack: 0.36, guard: 0.32, break: 0.32 },
  guardWhenPlayerReady: 2,
  counterWhenRead: 2.2,
  enemyUltimateRate: 0.8,
  suddenDeathRounds: 3,
}

const isBasic = (move: MoveId): move is BasicMove => move !== 'ultimate'

const gain = (momentum: number, rules: BattleRules): number => Math.min(rules.maxMomentum, momentum + 1)

const clampHp = (hp: number): number => Math.max(0, hp)

/** 气势蓄满才能用绝技 */
export const canUseMove = (move: MoveId, player: FighterState, rules: BattleRules = DEFAULT_RULES): boolean =>
  move !== 'ultimate' || player.momentum >= rules.maxMomentum

/**
 * 结算一回合交手。气势规则：
 * - 赢下交手：气势 +1；输掉：气势清零；
 * - 拼刀 / 硬拼 / 对峙：气势不变；
 * - 施展绝技：气势立刻清零（无论命中还是被挡）。
 */
export function resolveClash(
  playerMove: MoveId,
  enemyMove: MoveId,
  playerMomentum: number,
  enemyMomentum: number,
  rules: BattleRules = DEFAULT_RULES,
): ClashOutcome {
  const d = rules.damage

  // 双方都出绝技：对轰
  if (playerMove === 'ultimate' && enemyMove === 'ultimate') {
    return {
      winner: 'none',
      damageToPlayer: d.ultimateClash,
      damageToEnemy: d.ultimateClash,
      playerMomentum: 0,
      enemyMomentum: 0,
      parried: false,
      ultimate: 'both',
    }
  }

  // 玩家绝技
  if (playerMove === 'ultimate') {
    if (enemyMove === 'guard') {
      return {
        winner: 'enemy',
        damageToPlayer: d.guardBeatsAttack,
        damageToEnemy: 0,
        playerMomentum: 0,
        enemyMomentum: gain(enemyMomentum, rules),
        parried: true,
        ultimate: 'player',
      }
    }
    return {
      winner: 'player',
      damageToPlayer: 0,
      damageToEnemy: d.ultimate,
      playerMomentum: 0,
      enemyMomentum: 0,
      parried: false,
      ultimate: 'player',
    }
  }

  // 敌方杀招
  if (enemyMove === 'ultimate') {
    if (playerMove === 'guard') {
      return {
        winner: 'player',
        damageToPlayer: 0,
        damageToEnemy: d.guardBeatsAttack,
        playerMomentum: gain(playerMomentum, rules),
        enemyMomentum: 0,
        parried: true,
        ultimate: 'enemy',
      }
    }
    return {
      winner: 'enemy',
      damageToPlayer: d.ultimate,
      damageToEnemy: 0,
      playerMomentum: 0,
      enemyMomentum: 0,
      parried: false,
      ultimate: 'enemy',
    }
  }

  // 三招互拼
  if (playerMove === enemyMove) {
    const mutual = playerMove === 'attack' ? d.attackClash : playerMove === 'break' ? d.breakClash : 0
    return {
      winner: 'none',
      damageToPlayer: mutual,
      damageToEnemy: mutual,
      playerMomentum,
      enemyMomentum,
      parried: false,
      ultimate: null,
    }
  }

  if (BEATS[playerMove] === enemyMove) {
    const damage = playerMove === 'attack' ? d.attackBeatsBreak : playerMove === 'guard' ? d.guardBeatsAttack : d.breakBeatsGuard
    return {
      winner: 'player',
      damageToPlayer: 0,
      damageToEnemy: damage,
      playerMomentum: gain(playerMomentum, rules),
      enemyMomentum: 0,
      parried: false,
      ultimate: null,
    }
  }

  const damage = enemyMove === 'attack' ? d.attackBeatsBreak : enemyMove === 'guard' ? d.guardBeatsAttack : d.breakBeatsGuard
  return {
    winner: 'enemy',
    damageToPlayer: damage,
    damageToEnemy: 0,
    playerMomentum: 0,
    enemyMomentum: gain(enemyMomentum, rules),
    parried: false,
    ultimate: null,
  }
}

/** mulberry32：同一个状态总是给出同一个随机数，便于单测与复现 */
export function nextRandom(state: number): [number, number] {
  const next = (state + 0x6d2b79f5) >>> 0
  let t = next
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return [((t ^ (t >>> 14)) >>> 0) / 4294967296, next]
}

/**
 * 敌方本回合的出招与意图预告：
 * - 气势蓄满时大概率出杀招，且杀招预告一定为真；
 * - 玩家气势蓄满时更倾向守（怕绝技）；
 * - 玩家连续两回合出同一招时，针对它的克制招权重提高（read = true，界面会提示）；
 * - 普通招的预告按 previewAccuracy 为真，否则在另外两招里随机虚招。
 */
export function planEnemyMove(
  input: { playerMomentum: number; enemyMomentum: number; lastMove: MoveId | null; prevMove: MoveId | null },
  config: Pick<BattleConfig, 'previewAccuracy'>,
  rngState: number,
  rules: BattleRules = DEFAULT_RULES,
): EnemyPlan {
  let rng = rngState
  const rand = (): number => {
    const [value, next] = nextRandom(rng)
    rng = next
    return value
  }

  const { lastMove, prevMove } = input
  const read = !!lastMove && isBasic(lastMove) && lastMove === prevMove

  if (input.enemyMomentum >= rules.maxMomentum && rand() < rules.enemyUltimateRate) {
    return { move: 'ultimate', preview: 'ultimate', read, rng }
  }

  const weights: Record<BasicMove, number> = { ...rules.enemyWeights }
  if (input.playerMomentum >= rules.maxMomentum) weights.guard *= rules.guardWhenPlayerReady
  if (read && lastMove && isBasic(lastMove)) weights[COUNTER[lastMove]] *= rules.counterWhenRead

  const total = weights.attack + weights.guard + weights.break
  let roll = rand() * total
  let move: BasicMove = 'break'
  for (const candidate of BASIC_MOVES) {
    roll -= weights[candidate]
    if (roll < 0) {
      move = candidate
      break
    }
  }

  let preview: MoveId = move
  if (rand() >= config.previewAccuracy) {
    const others = BASIC_MOVES.filter((m) => m !== move)
    preview = others[rand() < 0.5 ? 0 : 1]
  }

  return { move, preview, read, rng }
}

export interface JudgeInput {
  round: number
  player: FighterState
  enemy: FighterState
  suddenDeath: boolean
  /** 本回合结算（用于突然死亡：先赢下一次交手者胜） */
  clash: ClashOutcome | null
}

/**
 * 胜负判定：
 * - 气血先归零者负；双方同时归零判玩家负（两败俱伤）；
 * - 回合届满：比气血，再比气势；
 * - 仍平则进入突然死亡：先赢下一次交手者胜，最多再打 suddenDeathRounds 回合，
 *   仍未分胜负判玩家负（久战不下）。
 */
export function judge(input: JudgeInput, config: Pick<BattleConfig, 'maxRounds'>, rules: BattleRules = DEFAULT_RULES): BattleStatus {
  const { player, enemy, clash } = input
  if (player.hp <= 0 && enemy.hp <= 0) return 'lost'
  if (enemy.hp <= 0) return 'won'
  if (player.hp <= 0) return 'lost'

  if (input.suddenDeath) {
    if (clash && clash.winner !== 'none') return clash.winner === 'player' ? 'won' : 'lost'
    if (input.round >= config.maxRounds + rules.suddenDeathRounds) return 'lost'
    return 'ongoing'
  }

  if (input.round >= config.maxRounds) {
    if (player.hp !== enemy.hp) return player.hp > enemy.hp ? 'won' : 'lost'
    if (player.momentum !== enemy.momentum) return player.momentum > enemy.momentum ? 'won' : 'lost'
  }
  return 'ongoing'
}

/**
 * 把结算写进双方状态：气血不会低于 0，也不会超过上限。
 * 技能治疗只在扛下这一击之后生效——被击倒就是被击倒，治疗不能把人拉起来。
 */
export function applyClash(player: FighterState, enemy: FighterState, clash: ClashOutcome): { player: FighterState; enemy: FighterState } {
  const afterDamage = clampHp(player.hp - clash.damageToPlayer)
  const heal = afterDamage > 0 ? (clash.healToPlayer ?? 0) : 0
  return {
    player: {
      ...player,
      hp: Math.min(player.maxHp, afterDamage + heal),
      momentum: clash.playerMomentum,
    },
    enemy: { ...enemy, hp: clampHp(enemy.hp - clash.damageToEnemy), momentum: clash.enemyMomentum },
  }
}
