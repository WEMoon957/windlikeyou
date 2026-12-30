/**
 * 技能在对决里的效果：追加伤害、治疗、冷却，以及带技能时的胜率护栏。
 */
import { describe, expect, it } from 'vitest'
import { battleReducer, canUseSkill, createBattleState } from '../machine'
import type { BattleAction, BattleState } from '../machine'
import { COUNTER, DEFAULT_RULES, resolveClash } from '../rules'
import { toBattleSkill } from '../skills'
import type { BasicMove, BattleConfig, BattleSkill, MoveId } from '../types'

const config: BattleConfig = {
  id: 'test-duel',
  title: '测试对决',
  backgroundAssetId: 'bg-luofeng-night',
  player: { name: '甲', hp: 100 },
  enemy: { name: '乙', hp: 100 },
  previewAccuracy: 0.5,
  maxRounds: 6,
  outcomes: { win: 'win', lose: 'lose' },
}

const skill = (over: Partial<BattleSkill> = {}): BattleSkill => ({
  id: 'test_skill',
  name: '银针渡厄',
  base: 'attack',
  damage: 12,
  heal: 0,
  cooldown: 3,
  ...over,
})

const run = (state: BattleState, ...actions: BattleAction[]): BattleState =>
  actions.reduce((s, a) => battleReducer(s, a, config), state)

const started = (skills: BattleSkill[], seed = 7): BattleState =>
  run(createBattleState(config, seed, 1, DEFAULT_RULES, skills), { type: 'start' })

const basic = (move: MoveId): BasicMove => move as BasicMove

describe('技能在对决里的效果', () => {
  it('赢下交手时按技能数值追加伤害', () => {
    const needle = skill()
    // 找一个敌方出招被「攻」压制的开局（敌方出招由种子决定）
    let seed = 1
    let s = started([needle], seed)
    while (resolveClash('attack', s.enemyMove, 0, 0).winner !== 'player' && seed < 60) {
      seed += 1
      s = started([needle], seed)
    }
    const plain = resolveClash('attack', s.enemyMove, 0, 0)
    expect(plain.winner).toBe('player')

    // 结算按技能的归入招式进行，而不是玩家点的那一招
    const chosen = run(s, { type: 'choose', move: 'guard', skillId: 'test_skill' })
    expect(chosen.lastClash?.playerMove).toBe('attack')
    expect(chosen.lastClash?.clash.skill).toEqual({ id: 'test_skill', name: '银针渡厄' })
    expect(chosen.lastClash?.clash.damageToEnemy).toBe(plain.damageToEnemy + 12)
  })

  it('输掉交手不加伤害，但治疗量照常生效且不超过气血上限', () => {
    const pill = skill({ base: 'guard', damage: 0, heal: 30 })
    let seed = 1
    let s = started([pill], seed)
    while (resolveClash('guard', s.enemyMove, 0, 0).winner !== 'enemy' && seed < 60) {
      seed += 1
      s = started([pill], seed)
    }
    const plain = resolveClash('guard', s.enemyMove, 0, 0)
    expect(plain.winner).toBe('enemy')

    const chosen = run(s, { type: 'choose', move: 'guard', skillId: 'test_skill' })
    expect(chosen.lastClash?.clash.damageToEnemy).toBe(plain.damageToEnemy)
    const hit = run(chosen, { type: 'impact' })
    expect(hit.player.hp).toBe(Math.min(100, Math.max(0, 100 - plain.damageToPlayer) + 30))
  })

  it('用完进入冷却，冷却回合内不可再用', () => {
    const s = started([skill({ cooldown: 2 })])
    const first = run(
      s,
      { type: 'choose', move: COUNTER[basic(s.enemyMove)], skillId: 'test_skill' },
      { type: 'impact' },
      { type: 'settle' },
    )
    expect(first.cooldowns.test_skill).toBe(2)
    expect(canUseSkill(first, 'test_skill')).toBe(false)
    // 冷却中出招被忽略：状态不变
    expect(run(first, { type: 'choose', move: 'attack', skillId: 'test_skill' })).toBe(first)

    const second = run(first, { type: 'choose', move: 'guard' }, { type: 'impact' }, { type: 'settle' })
    expect(second.cooldowns.test_skill).toBe(1)
    const third = run(second, { type: 'choose', move: 'guard' }, { type: 'impact' }, { type: 'settle' })
    expect(canUseSkill(third, 'test_skill')).toBe(true)
  })

  it('没有的技能与不带技能的出招都不受影响', () => {
    const s = started([skill()])
    expect(run(s, { type: 'choose', move: 'attack', skillId: 'not_owned' })).toBe(s)

    const plain = started([])
    const chosen = run(plain, { type: 'choose', move: 'attack' })
    expect(chosen.lastClash?.clash.skill).toBeUndefined()
    expect(chosen.lastClash?.clash.healToPlayer).toBeUndefined()
  })

  it('玩家技能按类型归入三招克制体系', () => {
    const base = { skillId: 'x', name: '技能', description: '', characterId: null, level: 1, maxLevel: 3, damage: 10, heal: 5, cooldown: 2, nextCost: null, canUpgrade: false, unlockedAt: '2026-01-01T00:00:00.000Z' }
    expect(toBattleSkill({ ...base, kind: 'offense' }).base).toBe('attack')
    expect(toBattleSkill({ ...base, kind: 'heal' }).base).toBe('guard')
    expect(toBattleSkill({ ...base, kind: 'defense' }).base).toBe('guard')
    expect(toBattleSkill({ ...base, kind: 'support' }).base).toBe('break')
  })
})

describe('带技能时的数值护栏', () => {
  const skills = [
    skill({ id: 'needle', name: '银针渡厄', base: 'attack', damage: 12, heal: 0, cooldown: 3 }),
    skill({ id: 'pill', name: '清灵丹法', base: 'guard', damage: 0, heal: 10, cooldown: 2 }),
  ]

  /** 照预告克制的打法；带技能时优先用可用技能 */
  const playOne = (seed: number, useSkills: boolean): BattleState => {
    let s = started(useSkills ? skills : [], seed)
    for (let guard = 0; guard < 40 && s.phase === 'choose'; guard += 1) {
      const move: MoveId =
        s.preview === 'ultimate'
          ? 'guard'
          : s.player.momentum >= DEFAULT_RULES.maxMomentum && s.preview !== 'guard'
            ? 'ultimate'
            : COUNTER[basic(s.preview)]
      const usable = useSkills ? skills.find((k) => canUseSkill(s, k.id) && k.base === move) : undefined
      const action: BattleAction = usable
        ? { type: 'choose', move: usable.base, skillId: usable.id }
        : { type: 'choose', move }
      s = run(s, action, { type: 'impact' }, { type: 'settle' })
    }
    return s
  }

  it('技能让胜率提高但不会变成必胜', () => {
    const N = 1500
    let plainWins = 0
    let skillWins = 0
    for (let seed = 1; seed <= N; seed += 1) {
      if (playOne(seed * 7919, false).phase === 'won') plainWins += 1
      if (playOne(seed * 7919, true).phase === 'won') skillWins += 1
    }
    const plain = plainWins / N
    const withSkills = skillWins / N
    // eslint-disable-next-line no-console
    console.log(`胜率：基础 ${plain.toFixed(3)}，带技能 ${withSkills.toFixed(3)}`)
    expect(plain).toBeGreaterThan(0.6)
    expect(withSkills).toBeGreaterThanOrEqual(plain)
    expect(withSkills).toBeLessThan(0.95)
  })

  it('带技能也一定在回合上限内分出胜负，气血不会越界', () => {
    for (let seed = 1; seed <= 400; seed += 1) {
      const end = playOne(seed * 31, true)
      expect(['won', 'lost']).toContain(end.phase)
      expect(end.player.hp).toBeGreaterThanOrEqual(0)
      expect(end.player.hp).toBeLessThanOrEqual(end.player.maxHp)
      expect(end.enemy.hp).toBeGreaterThanOrEqual(0)
    }
  })
})
