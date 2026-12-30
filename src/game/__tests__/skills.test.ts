/**
 * 技能系统：引擎效果与条件、数值与角色数值联动、本地 Mock 的解锁与升级。
 */
import { describe, expect, it } from 'vitest'
import { GAME_ROOT_KEY, createLocalGameApi } from '../api/localGameApi'
import { memoryStore } from '../api/storage'
import type { GameApi } from '../api/contract'
import { applyEffects, evaluateCondition } from '../engine/engine'
import type { EngineState } from '../engine/engine'
import {
  maxSkillLevel,
  nextUpgradeCost,
  skillNumbers,
  skillVariables,
} from '../engine/skills'
import { findSkill, skillResources, skills as skillCatalog } from '../content/skills'

const emptyState = (): EngineState => ({
  variables: {},
  clues: new Set<string>(),
  relationships: new Map<string, number>(),
  completedChapters: new Set<string>(),
  endings: new Set<string>(),
  relationshipBounds: new Map(),
  skills: new Set<string>(),
  resources: new Map<string, number>(),
})

const setup = (guestId = 'guest-a') => {
  const store = memoryStore()
  let tick = 0
  const api = createLocalGameApi(store, () => new Date(1700000000000 + tick++ * 1000).toISOString(), () => guestId)
  return { store, api, guestId }
}

/** 沿剧情推进到目标节点：每次挑第一个可用出口 */
const walkTo = async (api: GameApi, chapterId: string, target: string): Promise<void> => {
  const chapters = await api.listChapters()
  const chapter = chapters.find((c) => c.id === chapterId)
  if (!chapter) throw new Error(`章节不存在：${chapterId}`)
  const entry = (await api.listNodes(chapterId)).nodes.find((n) => n.entry)
  if (!entry) throw new Error('章节没有入口节点')

  const step = async (nodeId: string) => {
    const view = (await api.listNodes(chapterId)).nodes.find((n) => n.id === nodeId)
    if (!view) throw new Error(`节点不存在：${nodeId}`)
    const choice = view.choices.find((c) => c.available)
    if (!choice) throw new Error(`节点 ${nodeId} 没有可用出口`)
    const action =
      choice.kind === 'next'
        ? { type: 'continue' as const }
        : { type: choice.kind, targetId: choice.id }
    const result = await api.advance({
      chapterId,
      chapterVersion: chapter.version,
      nodeId,
      action,
    })
    return result.node.id
  }

  let current = await step(entry.id)
  for (let i = 0; i < 60 && current !== target; i++) {
    current = await step(current)
  }
  if (current !== target) throw new Error(`未能推进到节点 ${target}`)
}

describe('技能引擎', () => {
  it('has_skill 条件按技能集合判断', () => {
    const state = emptyState()
    expect(evaluateCondition({ kind: 'has_skill', subject: 'ruokui_silver_needle', operator: 'eq', value: true }, state)).toBe(false)
    state.skills.add('ruokui_silver_needle')
    expect(evaluateCondition({ kind: 'has_skill', subject: 'ruokui_silver_needle', operator: 'eq', value: true }, state)).toBe(true)
    expect(evaluateCondition({ kind: 'has_skill', subject: 'ruokui_silver_needle', operator: 'ne', value: true }, state)).toBe(false)
  })

  it('unlock_skill 效果幂等：已获得的技能不重复解锁', () => {
    const state = emptyState()
    const first = applyEffects([{ kind: 'unlock_skill', subject: 'ruokui_qin_echo' }], state, { chapterCode: 'game-3' })
    expect(first).toEqual([{ type: 'skill_unlocked', skillId: 'ruokui_qin_echo' }])
    expect(state.skills.has('ruokui_qin_echo')).toBe(true)

    const second = applyEffects([{ kind: 'unlock_skill', subject: 'ruokui_qin_echo' }], state, { chapterCode: 'game-3' })
    expect(second).toEqual([])
  })

  it('grant_resource 效果累加余额，余额不足时拒绝扣除', () => {
    const state = emptyState()
    const events = applyEffects(
      [
        { kind: 'grant_resource', subject: 'insight', value: 3 },
        { kind: 'grant_resource', subject: 'insight', value: 2 },
      ],
      state,
      { chapterCode: 'game-2' },
    )
    expect(events).toEqual([
      { type: 'resource_granted', code: 'insight', amount: 3 },
      { type: 'resource_granted', code: 'insight', amount: 2 },
    ])
    expect(state.resources.get('insight')).toBe(5)

    expect(() =>
      applyEffects([{ kind: 'grant_resource', subject: 'insight', value: -9 }], state, { chapterCode: 'game-2' }),
    ).toThrow(/不足以扣除/)
  })
})

describe('技能数值与角色数值联动', () => {
  const skill = findSkill('ruokui_silver_needle')!

  it('等级基础值与角色数值系数共同决定有效数值', () => {
    expect(skillNumbers(skill, 1, {})).toEqual({ damage: 12, heal: 0, cooldown: 3 })
    expect(skillNumbers(skill, 2, {})).toEqual({ damage: 18, heal: 0, cooldown: 2 })
    // ruokui_trust 每点 +5 伤害
    expect(skillNumbers(skill, 1, { ruokui_trust: 2 })).toEqual({ damage: 22, heal: 0, cooldown: 3 })
    expect(skillNumbers(skill, 3, { ruokui_trust: 1 })).toEqual({ damage: 31, heal: 0, cooldown: 2 })
  })

  it('升级消耗按下一级取值，满级返回 null', () => {
    expect(nextUpgradeCost(skill.levels, 1)).toBe(3)
    expect(nextUpgradeCost(skill.levels, 3)).toBeNull()
    expect(maxSkillLevel(skill.levels)).toBe(3)
  })

  it('派生变量写入玩家变量，剧情条件即可读取技能数值', () => {
    const variables = skillVariables(skill, 2, { ruokui_trust: 2 })
    expect(variables).toEqual({
      skill_ruokui_silver_needle_damage: 28,
      skill_ruokui_silver_needle_heal: 0,
      skill_ruokui_silver_needle_cooldown: 2,
      skill_ruokui_silver_needle_level: 2,
    })
  })

  it('技能配置自洽：资源存在、等级连续、幂等键符合变量命名规则', () => {
    for (const s of skillCatalog) {
      expect(skillResources.some((r) => r.code === s.resourceCode)).toBe(true)
      expect(s.levels.map((l) => l.level)).toEqual(s.levels.map((_, i) => i + 1))
      expect(s.levels[0].cost).toBe(0)
      expect(/^[a-z][a-z0-9_]{0,63}$/.test(s.id)).toBe(true)
      expect(/^[a-z][a-z0-9_]{0,63}$/.test(`skill_${s.id}_damage`)).toBe(true)
      // 派生变量写入 player_variables：key 上限 64 字符，最长的是冷却字段
      expect(`skill_${s.id}_cooldown`.length).toBeLessThanOrEqual(64)
    }
  })
})

describe('本地 Mock 的技能流程', () => {
  it('推进剧情后自动解锁技能，并发放升级资源', async () => {
    const { api } = setup()
    await walkTo(api, 'game-2', 'maple-1')

    const owned = await api.listMySkills()
    const silver = owned.find((s) => s.skillId === 'ruokui_silver_needle')
    expect(silver).toBeDefined()
    expect(silver?.level).toBe(1)

    // 心得：第二章查证线索所得
    const resources = await api.listSkillResources()
    expect(resources).toEqual([{ code: 'insight', amount: expect.any(Number) }])
    expect(resources[0].amount).toBeGreaterThan(0)

    // 派生数值写入玩家变量
    const profile = await api.getProfile()
    expect(profile.variables.skill_ruokui_silver_needle_level).toBe(1)
    expect(typeof profile.variables.skill_ruokui_silver_needle_damage).toBe('number')
  })

  it('升级消耗资源、提升等级并刷新派生数值', async () => {
    const { api, store, guestId } = setup()
    await api.getSession()
    store.setItem(`${GAME_ROOT_KEY}:${guestId}:skills`, JSON.stringify({ ruokui_silver_needle: { level: 1, unlockedAt: '2026-01-01T00:00:00.000Z' } }))
    store.setItem(`${GAME_ROOT_KEY}:${guestId}:resources`, JSON.stringify({ insight: 10 }))

    const before = (await api.listMySkills()).find((s) => s.skillId === 'ruokui_silver_needle')!
    expect(before.canUpgrade).toBe(true)
    expect(before.nextCost).toBe(3)

    const result = await api.upgradeSkill('ruokui_silver_needle')
    expect(result.skill.level).toBe(2)
    expect(result.skill.damage).toBe(before.damage + 6)
    expect(result.skill.cooldown).toBe(2)
    expect(result.resources).toEqual([{ code: 'insight', amount: 7 }])

    const profile = await api.getProfile()
    expect(profile.variables.skill_ruokui_silver_needle_level).toBe(2)
    expect(profile.variables.skill_ruokui_silver_needle_damage).toBe(result.skill.damage)
  })

  it('读档后派生数值按当前技能等级重算', async () => {
    const { api, store, guestId } = setup()
    await api.getSession()
    store.setItem(
      `${GAME_ROOT_KEY}:${guestId}:skills`,
      JSON.stringify({ ruokui_silver_needle: { level: 1, unlockedAt: '2026-01-01T00:00:00.000Z' } }),
    )
    store.setItem(`${GAME_ROOT_KEY}:${guestId}:resources`, JSON.stringify({ insight: 10 }))

    await api.createSave(1, '技能存档')
    await api.upgradeSkill('ruokui_silver_needle')
    await api.loadSave(1)

    const profile = await api.getProfile()
    expect(profile.variables.skill_ruokui_silver_needle_level).toBe(2)
    expect(profile.variables.skill_ruokui_silver_needle_damage).toBe(18)
  })

  it('未获得、资源不足与满级都会被拒绝', async () => {
    const { api, store, guestId } = setup()
    await api.getSession()

    await expect(api.upgradeSkill('ruokui_silver_needle')).rejects.toThrow(/尚未获得/)

    store.setItem(`${GAME_ROOT_KEY}:${guestId}:skills`, JSON.stringify({ ruokui_silver_needle: { level: 1, unlockedAt: '2026-01-01T00:00:00.000Z' } }))
    store.setItem(`${GAME_ROOT_KEY}:${guestId}:resources`, JSON.stringify({ insight: 1 }))
    await expect(api.upgradeSkill('ruokui_silver_needle')).rejects.toThrow(/资源不足/)

    store.setItem(`${GAME_ROOT_KEY}:${guestId}:skills`, JSON.stringify({ ruokui_silver_needle: { level: 3, unlockedAt: '2026-01-01T00:00:00.000Z' } }))
    await expect(api.upgradeSkill('ruokui_silver_needle')).rejects.toThrow(/已满级/)
  })

  it('技能目录对外可见，未获得的技能只显示解锁提示', async () => {
    const { api } = setup()
    const catalog = await api.listSkills()
    expect(catalog.map((s) => s.id)).toEqual(skillCatalog.map((s) => s.id))
    expect(catalog.every((s) => s.unlockHint.length > 0)).toBe(true)
    expect((await api.listMySkills())).toEqual([])
  })
})
