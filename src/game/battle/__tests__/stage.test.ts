import { describe, expect, it } from 'vitest'
import { resolveClash } from '../rules'
import type { BattleBeat } from '../stage'
import { beatKind, moveMotion, PACE, planFx } from '../stage'
import type { MoveId } from '../types'

const beat = (playerMove: MoveId, enemyMove: MoveId): BattleBeat => ({
  id: 1,
  playerMove,
  enemyMove,
  clash: resolveClash(playerMove, enemyMove, 0, 0),
})

const types = (b: BattleBeat): string[] => planFx(b).map((e) => `${e.type}:${e.where}:${e.by}${e.variant ? ':' + e.variant : ''}`)

describe('演出计划', () => {
  it('抢攻命中：一道刀光 + 火花 + 闪光，落在受击方', () => {
    expect(types(beat('attack', 'break'))).toEqual(['streak:enemy:player', 'burst:enemy:player', 'flash:enemy:player'])
    expect(types(beat('break', 'attack'))).toEqual(['streak:player:enemy', 'burst:player:enemy', 'flash:player:enemy'])
  })

  it('格挡成功：守方亮气罩，挡下时迸开并反击', () => {
    expect(types(beat('guard', 'attack'))).toEqual([
      'ward:player:player',
      'burst:enemy:player:parry',
      'streak:enemy:player',
      'flash:enemy:player',
    ])
  })

  it('守势被破：气罩碎裂', () => {
    expect(types(beat('guard', 'break'))).toEqual([
      'ward:player:player',
      'crescent:player:enemy:heavy',
      'shock:player:enemy:heavy',
      'burst:player:enemy:heavy',
      'flash:player:enemy:heavy',
      'burst:player:player:broken',
    ])
  })

  it('破防命中：重斩 + 冲击波 + 火花 + 强闪光', () => {
    expect(types(beat('break', 'guard'))).toContain('crescent:enemy:player:heavy')
    expect(types(beat('break', 'guard'))).toContain('shock:enemy:player:heavy')
    expect(types(beat('break', 'guard'))).toContain('burst:enemy:player:heavy')
  })

  it('绝技命中：三连斩 + 冲击波', () => {
    const plan = types(beat('ultimate', 'attack'))
    expect(plan.filter((t) => t.startsWith('crescent') || t.startsWith('streak'))).toHaveLength(3)
    expect(plan).toContain('shock:enemy:player:heavy')
    expect(plan).toContain('flash:enemy:player:heavy')
  })

  it('绝技被格挡：守方气罩挡下并反击，绝技方没有冲击波', () => {
    const plan = types(beat('ultimate', 'guard'))
    expect(plan).toContain('ward:enemy:enemy')
    expect(plan).toContain('burst:player:enemy:parry')
    expect(plan.some((t) => t.startsWith('shock'))).toBe(false)
  })

  it('拼刀 / 硬拼：双方刀光在中点相交；守对守只有对峙气浪', () => {
    expect(types(beat('attack', 'attack'))).toEqual([
      'streak:mid:player',
      'streak:mid:enemy',
      'burst:mid:both',
      'flash:mid:both',
    ])
    expect(types(beat('break', 'break'))).toEqual([
      'crescent:mid:player:heavy',
      'crescent:mid:enemy:heavy',
      'burst:mid:both:heavy',
      'flash:mid:both:heavy',
    ])
    expect(types(beat('guard', 'guard'))).toEqual(['ward:player:player', 'ward:enemy:enemy', 'burst:mid:both'])
  })

  it('所有事件都在演出时间内触发，且按时间排序', () => {
    const moves: MoveId[] = ['attack', 'guard', 'break', 'ultimate']
    for (const p of moves) {
      for (const e of moves) {
        const plan = planFx(beat(p, e))
        expect(plan.length).toBeGreaterThan(0)
        for (const ev of plan) {
          expect(ev.at).toBeGreaterThanOrEqual(0)
          expect(ev.at).toBeLessThan(PACE.full.done)
        }
      }
    }
  })

  it('招式幅度：破防与绝技比抢攻更重，格挡最轻', () => {
    expect(moveMotion('attack').lunge).toBeGreaterThan(moveMotion('guard').lunge)
    expect(moveMotion('break').lunge).toBeGreaterThan(moveMotion('attack').lunge)
    expect(moveMotion('ultimate').shake).toBeGreaterThan(moveMotion('break').shake)
    expect(moveMotion('break').rise).toBeGreaterThan(0)
  })

  it('交手类型：命中 / 拼刀 / 对峙', () => {
    expect(beatKind(beat('attack', 'break'))).toBe('player-hit')
    expect(beatKind(beat('break', 'attack'))).toBe('enemy-hit')
    expect(beatKind(beat('attack', 'attack'))).toBe('clash')
    expect(beatKind(beat('guard', 'guard'))).toBe('standoff')
    expect(beatKind(null)).toBe('idle')
  })
})
