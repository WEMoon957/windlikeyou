/**
 * 对决状态机（纯 reducer）：intro → choose → resolve →（choose | won | lost）。
 *
 * - 敌方每回合的出招在回合开始时就已决定（enemyMove），玩家只看得到预告（preview）；
 * - choose 之后进入 resolve：舞台先演出，命中时发 impact 写入气血与气势，演完发 settle；
 * - lastClash 保留最近一次交手的记录，结算后供界面显示旁白；
 * - 胜负判定见 rules.judge；再战用新种子重开（retry）。
 */
import { applyClash, canUseMove, DEFAULT_RULES, judge, planEnemyMove, resolveClash } from './rules'
import type { BattleRules } from './rules'
import type { BattleConfig, BattleSkill, ClashOutcome, FighterState, MoveId } from './types'

export type BattlePhase = 'intro' | 'choose' | 'resolve' | 'won' | 'lost'

/** 结算原因：击倒 / 回合届满比气血 / 突然死亡先赢一手 / 久战不下 */
export type BattleEnding = 'ko' | 'rounds' | 'sudden' | 'stuck'

/** 一次交手的记录 */
export interface ClashRecord {
  playerMove: MoveId
  enemyMove: MoveId
  clash: ClashOutcome
}

export interface BattleState {
  phase: BattlePhase
  /** 当前回合数（从 1 开始） */
  round: number
  player: FighterState
  enemy: FighterState
  /** 敌方本回合实际出招 */
  enemyMove: MoveId
  /** 敌方本回合的意图预告（可能是虚招） */
  preview: MoveId
  /** 敌方这一回合是否针对了玩家连续使用的招式 */
  read: boolean
  lastMove: MoveId | null
  prevMove: MoveId | null
  /** 最近一次交手（choose 之后才有，结算后保留） */
  lastClash: ClashRecord | null
  /** 结算原因（分出胜负后才有） */
  ending: BattleEnding | null
  /** 本回合结算是否已写进状态（舞台演到命中时触发） */
  committed: boolean
  suddenDeath: boolean
  /** 第几次挑战（再战 +1） */
  attempt: number
  rng: number
  seed: number
  /** 玩家可用的技能：外部传入，状态机只读 */
  skills: BattleSkill[]
  /** 各技能剩余冷却回合（0 或缺省表示可用） */
  cooldowns: Record<string, number>
}

export type BattleAction =
  | { type: 'start' }
  /** 带 skillId 时按技能的归入招式结算，并附加技能效果 */
  | { type: 'choose'; move: MoveId; skillId?: string }
  | { type: 'impact' }
  | { type: 'settle' }
  | { type: 'retry'; seed: number }

/** 技能是否可用：已拥有且不在冷却中 */
export const canUseSkill = (state: BattleState, skillId: string): boolean =>
  state.skills.some((s) => s.id === skillId) && (state.cooldowns[skillId] ?? 0) <= 0

/** 技能效果：赢下交手追加伤害；无论胜负都恢复治疗量 */
function withSkill(clash: ClashOutcome, skill: BattleSkill): ClashOutcome {
  return {
    ...clash,
    damageToEnemy: clash.winner === 'player' ? clash.damageToEnemy + skill.damage : clash.damageToEnemy,
    healToPlayer: skill.heal,
    skill: { id: skill.id, name: skill.name },
  }
}

/** 回合结束后推进冷却：全部减一，本回合用过的技能重新计时 */
function tickCooldowns(state: BattleState, usedSkillId: string | null): Record<string, number> {
  const next: Record<string, number> = {}
  for (const [id, left] of Object.entries(state.cooldowns)) {
    if (left > 1) next[id] = left - 1
  }
  if (usedSkillId) {
    const skill = state.skills.find((s) => s.id === usedSkillId)
    if (skill) next[skill.id] = skill.cooldown
  }
  return next
}

export function createBattleState(
  config: BattleConfig,
  seed: number,
  attempt = 1,
  rules: BattleRules = DEFAULT_RULES,
  skills: BattleSkill[] = [],
): BattleState {
  const player: FighterState = { hp: config.player.hp, maxHp: config.player.hp, momentum: 0 }
  const enemy: FighterState = { hp: config.enemy.hp, maxHp: config.enemy.hp, momentum: 0 }
  const plan = planEnemyMove(
    { playerMomentum: 0, enemyMomentum: 0, lastMove: null, prevMove: null },
    config,
    seed >>> 0,
    rules,
  )
  return {
    phase: 'intro',
    round: 1,
    player,
    enemy,
    enemyMove: plan.move,
    preview: plan.preview,
    read: plan.read,
    lastMove: null,
    prevMove: null,
    lastClash: null,
    ending: null,
    committed: false,
    suddenDeath: false,
    attempt,
    rng: plan.rng,
    seed: seed >>> 0,
    skills,
    cooldowns: {},
  }
}

export function battleReducer(
  state: BattleState,
  action: BattleAction,
  config: BattleConfig,
  rules: BattleRules = DEFAULT_RULES,
): BattleState {
  switch (action.type) {
    case 'retry':
      return createBattleState(config, action.seed, state.attempt + 1, rules, state.skills)

    case 'start':
      return state.phase === 'intro' ? { ...state, phase: 'choose' } : state

    case 'choose': {
      if (state.phase !== 'choose') return state
      if (!canUseMove(action.move, state.player, rules)) return state
      // 技能：必须拥有且不在冷却中；结算按技能的归入招式进行
      const skill = action.skillId ? state.skills.find((s) => s.id === action.skillId) : undefined
      if (action.skillId && !skill) return state
      if (skill && (state.cooldowns[skill.id] ?? 0) > 0) return state
      const move = skill ? skill.base : action.move
      const resolved = resolveClash(move, state.enemyMove, state.player.momentum, state.enemy.momentum, rules)
      const clash = skill ? withSkill(resolved, skill) : resolved
      return {
        ...state,
        phase: 'resolve',
        lastClash: { playerMove: move, enemyMove: state.enemyMove, clash },
        committed: false,
      }
    }

    case 'impact': {
      if (state.phase !== 'resolve' || !state.lastClash || state.committed) return state
      const next = applyClash(state.player, state.enemy, state.lastClash.clash)
      return { ...state, player: next.player, enemy: next.enemy, committed: true }
    }

    case 'settle': {
      if (state.phase !== 'resolve' || !state.lastClash) return state
      // 舞台没来得及发 impact 就 settle 时补写一次，保证结算不丢
      const committed = state.committed ? state : battleReducer(state, { type: 'impact' }, config, rules)
      const record = committed.lastClash as ClashRecord
      const status = judge(
        {
          round: committed.round,
          player: committed.player,
          enemy: committed.enemy,
          suddenDeath: committed.suddenDeath,
          clash: record.clash,
        },
        config,
        rules,
      )
      if (status !== 'ongoing') {
        const ending: BattleEnding =
          committed.player.hp <= 0 || committed.enemy.hp <= 0
            ? 'ko'
            : committed.suddenDeath
              ? record.clash.winner !== 'none'
                ? 'sudden'
                : 'stuck'
              : 'rounds'
        return { ...committed, phase: status === 'won' ? 'won' : 'lost', ending }
      }

      const cooldowns = tickCooldowns(committed, record.clash.skill?.id ?? null)

      const plan = planEnemyMove(
        {
          playerMomentum: committed.player.momentum,
          enemyMomentum: committed.enemy.momentum,
          lastMove: record.playerMove,
          prevMove: committed.lastMove,
        },
        config,
        committed.rng,
        rules,
      )
      return {
        ...committed,
        phase: 'choose',
        round: committed.round + 1,
        enemyMove: plan.move,
        preview: plan.preview,
        read: plan.read,
        prevMove: committed.lastMove,
        lastMove: record.playerMove,
        committed: false,
        suddenDeath: committed.suddenDeath || committed.round >= config.maxRounds,
        rng: plan.rng,
        cooldowns,
      }
    }
  }
}
