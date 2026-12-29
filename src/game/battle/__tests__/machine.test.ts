import { describe, expect, it } from 'vitest'
import { battleReducer, createBattleState } from '../machine'
import type { BattleAction, BattleState } from '../machine'
import { COUNTER, DEFAULT_RULES } from '../rules'
import type { BattleConfig, MoveId } from '../types'

const moves: MoveId[] = ['attack', 'guard', 'break']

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

const run = (state: BattleState, ...actions: BattleAction[]): BattleState =>
  actions.reduce((s, a) => battleReducer(s, a, config), state)

/** 打一整回合：出招 → 命中 → 结算 */
const round = (state: BattleState, move: MoveId): BattleState =>
  run(state, { type: 'choose', move }, { type: 'impact' }, { type: 'settle' })

const play = (state: BattleState, pick: (s: BattleState) => MoveId): BattleState => {
  let s = run(state, { type: 'start' })
  for (let guard = 0; guard < 40 && s.phase === 'choose'; guard += 1) s = round(s, pick(s))
  return s
}

describe('对决状态机', () => {
  it('开场：敌方已决定第一回合的出招，玩家只看到预告', () => {
    const s = createBattleState(config, 7)
    expect(s).toMatchObject({ phase: 'intro', round: 1, attempt: 1, suddenDeath: false, lastClash: null })
    expect(s.player).toEqual({ hp: 100, maxHp: 100, momentum: 0 })
    expect(run(s, { type: 'start' })).toMatchObject({ phase: 'choose' })
  })

  it('同一组种子与操作总是得到同一场战斗', () => {
    const pick = (s: BattleState): MoveId => (s.player.momentum >= DEFAULT_RULES.maxMomentum ? 'ultimate' : 'attack')
    expect(play(createBattleState(config, 42), pick)).toEqual(play(createBattleState(config, 42), pick))
    expect(play(createBattleState(config, 42), pick)).not.toEqual(play(createBattleState(config, 43), pick))
  })

  it('出招后进入演出：命中前不写入状态，命中只写一次', () => {
    const s = run(createBattleState(config, 3), { type: 'start' }, { type: 'choose', move: 'attack' })
    expect(s.phase).toBe('resolve')
    expect(s.lastClash).toMatchObject({ playerMove: 'attack', enemyMove: s.enemyMove })
    expect(s.player.hp).toBe(100)

    const hit = run(s, { type: 'impact' })
    expect(hit.committed).toBe(true)
    expect(hit.player.hp).toBe(100 - (s.lastClash?.clash.damageToPlayer ?? 0))
    expect(hit.enemy.hp).toBe(100 - (s.lastClash?.clash.damageToEnemy ?? 0))
    expect(run(hit, { type: 'impact' })).toEqual(hit)
  })

  it('演出结束才进入下一回合；没发命中就直接结算也不会丢结算', () => {
    const s = run(createBattleState(config, 3), { type: 'start' }, { type: 'choose', move: 'attack' })
    const settled = run(s, { type: 'settle' })
    expect(settled.player.hp).toBe(100 - (s.lastClash?.clash.damageToPlayer ?? 0))
    expect(settled.phase).toBe('choose')
    expect(settled.round).toBe(2)
    expect(settled.lastClash).toMatchObject({ playerMove: 'attack' })
    expect(settled.lastMove).toBe('attack')
    expect(settled.prevMove).toBeNull()
  })

  it('非法操作被忽略：气势不满不能用绝技，非选择阶段不能出招', () => {
    const s = run(createBattleState(config, 5), { type: 'start' })
    expect(run(s, { type: 'choose', move: 'ultimate' })).toBe(s)
    const resolving = run(s, { type: 'choose', move: 'guard' })
    expect(run(resolving, { type: 'choose', move: 'attack' })).toBe(resolving)
    expect(run(s, { type: 'settle' })).toBe(s)
  })

  it('再战：换新种子，挑战次数 +1', () => {
    const done = play(createBattleState(config, 11), () => 'guard')
    const again = run(done, { type: 'retry', seed: 12 })
    expect(again).toMatchObject({ phase: 'intro', round: 1, attempt: 2, seed: 12, lastClash: null })
    expect(again.player).toEqual({ hp: 100, maxHp: 100, momentum: 0 })
  })

  it('任何打法都会在回合上限内分出胜负，气血不会为负', () => {
    for (let seed = 1; seed <= 600; seed += 1) {
      const pick = (s: BattleState): MoveId =>
        s.player.momentum >= DEFAULT_RULES.maxMomentum ? 'ultimate' : moves[(seed + s.round) % 3]
      const end = play(createBattleState(config, seed), pick)
      expect(['won', 'lost']).toContain(end.phase)
      expect(end.round).toBeLessThanOrEqual(config.maxRounds + DEFAULT_RULES.suddenDeathRounds)
      expect(end.player.hp).toBeGreaterThanOrEqual(0)
      expect(end.enemy.hp).toBeGreaterThanOrEqual(0)
      expect(end.player.momentum).toBeLessThanOrEqual(DEFAULT_RULES.maxMomentum)
      expect(end.enemy.momentum).toBeLessThanOrEqual(DEFAULT_RULES.maxMomentum)
    }
  })

  it('结算原因与实际结束方式一致', () => {
    for (let seed = 1; seed <= 400; seed += 1) {
      const end = play(createBattleState(config, seed * 31), (s) => moves[(seed + s.round) % 3])
      expect(['won', 'lost']).toContain(end.phase)
      const expected =
        end.player.hp <= 0 || end.enemy.hp <= 0
          ? 'ko'
          : end.suddenDeath
            ? end.lastClash?.clash.winner !== 'none'
              ? 'sudden'
              : 'stuck'
            : 'rounds'
      expect(end.ending, `seed ${seed}`).toBe(expected)
    }
  })

  it('数值护栏：照预告克不是必胜，固定一招也赢不了', () => {
    const N = 3000
    const winRate = (pick: (s: BattleState) => MoveId): number => {
      let wins = 0
      for (let seed = 1; seed <= N; seed += 1) if (play(createBattleState(config, seed * 7919), pick).phase === 'won') wins += 1
      return wins / N
    }
    const follower = winRate((s) => {
      if (s.preview === 'ultimate') return 'guard'
      if (s.player.momentum >= DEFAULT_RULES.maxMomentum && s.preview !== 'guard') return 'ultimate'
      return COUNTER[s.preview]
    })
    // 预告准确率调高或绝技超模时，这个上界会先被突破
    expect(follower).toBeGreaterThan(0.6)
    expect(follower).toBeLessThan(0.9)
    for (const move of moves) expect(winRate(() => move)).toBeLessThan(0.45)
  })
})
