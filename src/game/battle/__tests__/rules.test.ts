import { describe, expect, it } from 'vitest'
import {
  BASIC_MOVES,
  BEATS,
  COUNTER,
  DEFAULT_RULES,
  canUseMove,
  judge,
  nextRandom,
  planEnemyMove,
  resolveClash,
} from '../rules'
import type { BattleConfig, MoveId } from '../types'

const d = DEFAULT_RULES.damage
const MAX = DEFAULT_RULES.maxMomentum
const config: Pick<BattleConfig, 'previewAccuracy' | 'maxRounds'> = { previewAccuracy: 0.5, maxRounds: 6 }

const idle = { playerMomentum: 0, enemyMomentum: 0, lastMove: null, prevMove: null }

describe('出招判定', () => {
  it('三招循环克制：攻破守、守克攻、破克守', () => {
    expect(BEATS).toEqual({ attack: 'break', guard: 'attack', break: 'guard' })
    expect(COUNTER).toEqual({ attack: 'guard', guard: 'break', break: 'attack' })

    expect(resolveClash('attack', 'break', 0, 0)).toMatchObject({
      winner: 'player',
      damageToEnemy: d.attackBeatsBreak,
      damageToPlayer: 0,
      playerMomentum: 1,
      enemyMomentum: 0,
    })
    expect(resolveClash('guard', 'attack', 0, 0)).toMatchObject({ winner: 'player', damageToEnemy: d.guardBeatsAttack })
    expect(resolveClash('break', 'guard', 0, 0)).toMatchObject({ winner: 'player', damageToEnemy: d.breakBeatsGuard })
  })

  it('被克的一方受伤害，气势清零', () => {
    expect(resolveClash('break', 'attack', 1, 1)).toMatchObject({
      winner: 'enemy',
      damageToPlayer: d.attackBeatsBreak,
      damageToEnemy: 0,
      playerMomentum: 0,
      enemyMomentum: 2,
    })
    expect(resolveClash('attack', 'guard', 1, 1)).toMatchObject({ winner: 'enemy', damageToPlayer: d.guardBeatsAttack, enemyMomentum: 2 })
    expect(resolveClash('guard', 'break', 1, 1)).toMatchObject({ winner: 'enemy', damageToPlayer: d.breakBeatsGuard, enemyMomentum: 2 })
  })

  it('拼刀 / 硬拼 / 对峙：双方各受或无伤，气势不变', () => {
    expect(resolveClash('attack', 'attack', 1, 1)).toMatchObject({
      winner: 'none',
      damageToPlayer: d.attackClash,
      damageToEnemy: d.attackClash,
      playerMomentum: 1,
      enemyMomentum: 1,
    })
    expect(resolveClash('break', 'break', 1, 1)).toMatchObject({ winner: 'none', damageToPlayer: d.breakClash, damageToEnemy: d.breakClash })
    expect(resolveClash('guard', 'guard', 1, 1)).toMatchObject({ winner: 'none', damageToPlayer: 0, damageToEnemy: 0, playerMomentum: 1 })
  })

  it('绝技：命中攻与破，被守挡下反震；用后气势清空', () => {
    for (const enemyMove of ['attack', 'break'] as const) {
      expect(resolveClash('ultimate', enemyMove, MAX, 1)).toMatchObject({
        winner: 'player',
        damageToEnemy: d.ultimate,
        damageToPlayer: 0,
        playerMomentum: 0,
        enemyMomentum: 0,
        parried: false,
        ultimate: 'player',
      })
    }
    expect(resolveClash('ultimate', 'guard', MAX, 1)).toMatchObject({
      winner: 'enemy',
      damageToPlayer: d.guardBeatsAttack,
      damageToEnemy: 0,
      playerMomentum: 0,
      enemyMomentum: 2,
      parried: true,
      ultimate: 'player',
    })
  })

  it('敌方杀招：命中攻与破，被守挡下反击', () => {
    for (const playerMove of ['attack', 'break'] as const) {
      expect(resolveClash(playerMove, 'ultimate', 1, MAX)).toMatchObject({
        winner: 'enemy',
        damageToPlayer: d.ultimate,
        playerMomentum: 0,
        enemyMomentum: 0,
        ultimate: 'enemy',
      })
    }
    expect(resolveClash('guard', 'ultimate', 1, MAX)).toMatchObject({
      winner: 'player',
      damageToEnemy: d.guardBeatsAttack,
      damageToPlayer: 0,
      playerMomentum: 2,
      enemyMomentum: 0,
      parried: true,
      ultimate: 'enemy',
    })
  })

  it('绝技对轰：双方各受，气势清空', () => {
    expect(resolveClash('ultimate', 'ultimate', MAX, MAX)).toMatchObject({
      winner: 'none',
      damageToPlayer: d.ultimateClash,
      damageToEnemy: d.ultimateClash,
      playerMomentum: 0,
      enemyMomentum: 0,
      ultimate: 'both',
    })
  })

  it('气势不会超过上限；不满时不能施展绝技', () => {
    expect(resolveClash('attack', 'break', MAX, 0).playerMomentum).toBe(MAX)
    expect(canUseMove('ultimate', { hp: 10, maxHp: 10, momentum: MAX - 1 })).toBe(false)
    expect(canUseMove('ultimate', { hp: 10, maxHp: 10, momentum: MAX })).toBe(true)
    for (const move of BASIC_MOVES) expect(canUseMove(move, { hp: 10, maxHp: 10, momentum: 0 })).toBe(true)
  })
})

describe('敌方出招与意图预告', () => {
  it('随机数确定且落在 [0, 1)', () => {
    let state = 1
    const seen = new Set<number>()
    for (let i = 0; i < 500; i += 1) {
      const [value, next] = nextRandom(state)
      expect(value).toBeGreaterThanOrEqual(0)
      expect(value).toBeLessThan(1)
      expect(nextRandom(state)[0]).toBe(value)
      seen.add(value)
      state = next
    }
    expect(seen.size).toBe(500)
  })

  it('杀招的预告一定为真，且只在气势蓄满时出现', () => {
    for (let seed = 1; seed <= 2000; seed += 1) {
      const full = planEnemyMove({ ...idle, enemyMomentum: MAX }, config, seed)
      if (full.move === 'ultimate') expect(full.preview).toBe('ultimate')
      const empty = planEnemyMove(idle, config, seed)
      expect(empty.move).not.toBe('ultimate')
    }
  })

  it('预告准确率符合配置；虚招只会是另外两招之一', () => {
    const N = 20000
    let truth = 0
    for (let seed = 1; seed <= N; seed += 1) {
      const plan = planEnemyMove(idle, config, seed)
      if (plan.preview === plan.move) truth += 1
      else expect(BASIC_MOVES).toContain(plan.preview)
      expect(plan.move).not.toBe('ultimate')
    }
    expect(truth / N).toBeGreaterThan(config.previewAccuracy - 0.02)
    expect(truth / N).toBeLessThan(config.previewAccuracy + 0.02)
  })

  it('玩家气势蓄满时敌方更倾向守', () => {
    const ratio = (playerMomentum: number): number => {
      let guard = 0
      const N = 20000
      for (let seed = 1; seed <= N; seed += 1) {
        if (planEnemyMove({ ...idle, playerMomentum }, config, seed).move === 'guard') guard += 1
      }
      return guard / N
    }
    const calm = ratio(0)
    const ready = ratio(MAX)
    expect(ready).toBeGreaterThan(calm * 1.3)
  })

  it('玩家连续两回合出同一招会被针对', () => {
    const N = 20000
    const count = (lastMove: MoveId | null, prevMove: MoveId | null): number => {
      let guard = 0
      for (let seed = 1; seed <= N; seed += 1) {
        const plan = planEnemyMove({ ...idle, lastMove, prevMove }, config, seed)
        expect(plan.read).toBe(lastMove !== null && lastMove === prevMove)
        if (plan.move === 'guard') guard += 1
      }
      return guard / N
    }
    // 上一招是攻：克制它的是守
    const plain = count('attack', 'break')
    const read = count('attack', 'attack')
    expect(read).toBeGreaterThan(plain * 1.4)
  })
})

describe('胜负判定', () => {
  const fighter = (hp: number, momentum = 0) => ({ hp, maxHp: 100, momentum })

  it('气血先归零者负；双方同时归零判玩家负', () => {
    expect(judge({ round: 2, player: fighter(40), enemy: fighter(0), suddenDeath: false, clash: null }, config)).toBe('won')
    expect(judge({ round: 2, player: fighter(0), enemy: fighter(40), suddenDeath: false, clash: null }, config)).toBe('lost')
    expect(judge({ round: 2, player: fighter(0), enemy: fighter(0), suddenDeath: false, clash: null }, config)).toBe('lost')
  })

  it('回合届满：先比气血，再比气势', () => {
    expect(judge({ round: 6, player: fighter(30), enemy: fighter(20), suddenDeath: false, clash: null }, config)).toBe('won')
    expect(judge({ round: 6, player: fighter(20), enemy: fighter(30), suddenDeath: false, clash: null }, config)).toBe('lost')
    expect(judge({ round: 6, player: fighter(20, 1), enemy: fighter(20, 0), suddenDeath: false, clash: null }, config)).toBe('won')
    expect(judge({ round: 6, player: fighter(20, 0), enemy: fighter(20, 1), suddenDeath: false, clash: null }, config)).toBe('lost')
    expect(judge({ round: 6, player: fighter(20), enemy: fighter(20), suddenDeath: false, clash: null }, config)).toBe('ongoing')
    expect(judge({ round: 5, player: fighter(10), enemy: fighter(90), suddenDeath: false, clash: null }, config)).toBe('ongoing')
  })

  it('突然死亡：先赢下一次交手者胜；拖满仍判玩家负', () => {
    const win = { winner: 'player', damageToPlayer: 0, damageToEnemy: 24, playerMomentum: 1, enemyMomentum: 0, parried: false, ultimate: null } as const
    const lose = { ...win, winner: 'enemy' } as const
    const none = { ...win, winner: 'none' } as const
    expect(judge({ round: 7, player: fighter(20), enemy: fighter(20), suddenDeath: true, clash: win }, config)).toBe('won')
    expect(judge({ round: 7, player: fighter(20), enemy: fighter(20), suddenDeath: true, clash: lose }, config)).toBe('lost')
    expect(judge({ round: 7, player: fighter(20), enemy: fighter(20), suddenDeath: true, clash: none }, config)).toBe('ongoing')
    expect(judge({ round: 8, player: fighter(20), enemy: fighter(20), suddenDeath: true, clash: none }, config)).toBe('ongoing')
    expect(judge({ round: 9, player: fighter(20), enemy: fighter(20), suddenDeath: true, clash: none }, config)).toBe('lost')
  })
})
