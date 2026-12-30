import { describe, expect, it } from 'vitest'
import { applyEffects, evaluateCondition, evaluateConditions, relationshipKey } from '../engine/engine'
import type { EngineState } from '../engine/engine'
import type { CompareOperator } from '../content/story/types'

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

describe('本地剧情引擎', () => {
  it('变量条件：未设置时按 null 比较', () => {
    const state = emptyState()
    expect(evaluateCondition({ kind: 'variable', subject: 'caution', operator: 'gte', value: 2 }, state)).toBe(false)
    state.variables.caution = 2
    expect(evaluateCondition({ kind: 'variable', subject: 'caution', operator: 'gte', value: 2 }, state)).toBe(true)
    expect(evaluateCondition({ kind: 'variable', subject: 'caution', operator: 'gt', value: 2 }, state)).toBe(false)
  })

  it('线索、章节、结局条件按集合判断', () => {
    const state = emptyState()
    expect(evaluateCondition({ kind: 'has_clue', subject: 'clue-a', operator: 'eq', value: true }, state)).toBe(false)
    state.clues.add('clue-a')
    state.completedChapters.add('game-2')
    state.endings.add('end-a')
    expect(evaluateCondition({ kind: 'has_clue', subject: 'clue-a', operator: 'eq', value: true }, state)).toBe(true)
    expect(evaluateCondition({ kind: 'chapter_completed', subject: 'game-2', operator: 'eq', value: true }, state)).toBe(true)
    expect(evaluateCondition({ kind: 'chapter_completed', subject: 'game-3', operator: 'eq', value: true }, state)).toBe(false)
  })

  it('关系条件使用初始值与上下界', () => {
    const state = emptyState()
    const key = relationshipKey('ruokui', 'trust')
    state.relationshipBounds.set(key, { min: 0, max: 100, initial: 20 })
    expect(evaluateCondition({ kind: 'relationship', subject: key, operator: 'gte', value: 20 }, state)).toBe(true)
    state.relationships.set(key, 5)
    expect(evaluateCondition({ kind: 'relationship', subject: key, operator: 'gte', value: 20 }, state)).toBe(false)
  })

  it('同一归属的条件全部满足才通过（AND）', () => {
    const state = emptyState()
    state.variables.caution = 3
    state.clues.add('clue-a')
    expect(
      evaluateConditions(
        [
          { kind: 'variable', subject: 'caution', operator: 'gte', value: 2 },
          { kind: 'has_clue', subject: 'clue-a', operator: 'eq', value: true },
        ],
        state,
      ),
    ).toBe(true)
    expect(
      evaluateConditions(
        [
          { kind: 'variable', subject: 'caution', operator: 'gte', value: 2 },
          { kind: 'has_clue', subject: 'clue-b', operator: 'eq', value: true },
        ],
        state,
      ),
    ).toBe(false)
  })

  it('效果按顺序应用并返回事件', () => {
    const state = emptyState()
    const events = applyEffects(
      [
        { kind: 'set_variable', subject: 'wounded', value: true },
        { kind: 'add_variable', subject: 'caution', value: 1 },
        { kind: 'add_variable', subject: 'caution', value: 2 },
        { kind: 'grant_clue', subject: 'clue-a' },
      ],
      state,
      { chapterCode: 'game-2' },
    )
    expect(state.variables).toEqual({ wounded: true, caution: 3 })
    expect(state.clues.has('clue-a')).toBe(true)
    expect(events.map((e) => e.type)).toEqual(['variable_changed', 'variable_changed', 'variable_changed', 'clue_granted'])
  })

  it('线索、结局、章节完成幂等：重复发放不产生事件', () => {
    const state = emptyState()
    const effects = [
      { kind: 'grant_clue' as const, subject: 'clue-a' },
      { kind: 'unlock_ending' as const, subject: 'end-a' },
      { kind: 'complete_chapter' as const, subject: '' },
    ]
    const first = applyEffects(effects, state, { chapterCode: 'game-2' })
    const second = applyEffects(effects, state, { chapterCode: 'game-2' })
    expect(first).toHaveLength(3)
    expect(second).toHaveLength(0)
    expect(state.completedChapters.has('game-2')).toBe(true)
  })

  it('关系变化被夹在上下界内', () => {
    const state = emptyState()
    const key = relationshipKey('ruokui', 'trust')
    state.relationshipBounds.set(key, { min: 0, max: 100, initial: 90 })
    const events = applyEffects([{ kind: 'change_relationship', subject: key, value: 150 }], state, {
      chapterCode: 'game-2',
    })
    expect(state.relationships.get(key)).toBe(100)
    expect(events[0]).toMatchObject({ type: 'relationship_changed', characterId: 'ruokui', kind: 'trust', value: 100 })
  })

  it('配置错误直接抛出，不静默忽略', () => {
    const state = emptyState()
    expect(() => applyEffects([{ kind: 'add_variable', subject: 'x', value: 'no' }], state, { chapterCode: 'c' })).toThrow()
    expect(() =>
      evaluateCondition({ kind: 'variable', subject: 'x', operator: 'unknown' as unknown as CompareOperator, value: 1 }, state),
    ).toThrow()
  })

  it('发放不存在的线索属于内容配置错误（与服务端一致）', () => {
    const state = emptyState()
    const known = new Set(['clue-ok'])
    expect(() =>
      applyEffects([{ kind: 'grant_clue', subject: 'clue-missing' }], state, {
        chapterCode: 'c',
        knownClueIds: known,
      }),
    ).toThrow(/不存在的线索/)
    expect(state.clues.size).toBe(0)

    applyEffects([{ kind: 'grant_clue', subject: 'clue-ok' }], state, {
      chapterCode: 'c',
      knownClueIds: known,
    })
    expect([...state.clues]).toEqual(['clue-ok'])
  })

  it('未提供线索清单时不做校验（保持向后兼容）', () => {
    const state = emptyState()
    applyEffects([{ kind: 'grant_clue', subject: 'clue-anything' }], state, { chapterCode: 'c' })
    expect([...state.clues]).toEqual(['clue-anything'])
  })
})
