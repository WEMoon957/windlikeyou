/** 剧情引擎纯函数单测：条件求值、效果应用、幂等与边界 */
import { describe, expect, it } from 'vitest'
import { applyEffects, evaluateConditions, relationshipKey } from '../src/modules/advance/engine'
import type { EngineState } from '../src/modules/advance/engine'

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

describe('条件求值', () => {
  it('同一归属下的条件必须全部满足（AND）', () => {
    const state = emptyState()
    state.variables.trust = 10
    state.clues.add('clue-a')
    expect(
      evaluateConditions(
        [
          { kind: 'has_clue', subject: 'clue-a', operator: 'eq', value: true },
          { kind: 'variable', subject: 'trust', operator: 'gte', value: 10 },
        ],
        state,
      ),
    ).toBe(true)
    expect(
      evaluateConditions(
        [
          { kind: 'has_clue', subject: 'clue-a', operator: 'eq', value: true },
          { kind: 'variable', subject: 'trust', operator: 'gt', value: 10 },
        ],
        state,
      ),
    ).toBe(false)
  })

  it('缺失变量按 null 比较，不会误判为相等', () => {
    const state = emptyState()
    expect(evaluateConditions([{ kind: 'variable', subject: 'x', operator: 'eq', value: null }], state)).toBe(true)
    expect(evaluateConditions([{ kind: 'variable', subject: 'x', operator: 'eq', value: 0 }], state)).toBe(false)
  })

  it('关系条件使用配置边界中的初始值', () => {
    const state = emptyState()
    state.relationshipBounds.set(relationshipKey('char-a', 'trust'), { min: 0, max: 100, initial: 30 })
    expect(
      evaluateConditions([{ kind: 'relationship', subject: 'char-a:trust', operator: 'gte', value: 30 }], state),
    ).toBe(true)
    expect(
      evaluateConditions([{ kind: 'relationship', subject: 'char-a:trust', operator: 'gt', value: 30 }], state),
    ).toBe(false)
  })

  it('章节完成与结局条件按集合判断', () => {
    const state = emptyState()
    state.completedChapters.add('ch1')
    expect(
      evaluateConditions([{ kind: 'chapter_completed', subject: 'ch1', operator: 'eq', value: true }], state),
    ).toBe(true)
    expect(
      evaluateConditions([{ kind: 'chapter_completed', subject: 'ch2', operator: 'eq', value: true }], state),
    ).toBe(false)
  })

  it('未知条件类型或运算符视为内容配置错误', () => {
    const state = emptyState()
    expect(() => evaluateConditions([{ kind: 'unknown', subject: 'x', operator: 'eq', value: 1 }], state)).toThrow(
      /内容配置错误/,
    )
    expect(() => evaluateConditions([{ kind: 'variable', subject: 'x', operator: 'like', value: 1 }], state)).toThrow(
      /内容配置错误/,
    )
  })
})

describe('效果应用', () => {
  it('按顺序应用并返回事件', () => {
    const state = emptyState()
    const events = applyEffects(
      [
        { kind: 'set_variable', subject: 'flag', value: true },
        { kind: 'add_variable', subject: 'trust', value: 10 },
        { kind: 'grant_clue', subject: 'clue-a', value: null },
        { kind: 'unlock_ending', subject: 'end-a', value: null },
        { kind: 'complete_chapter', subject: '', value: null },
      ],
      state,
      { chapterCode: 'ch1' },
    )
    expect(state.variables).toEqual({ flag: true, trust: 10 })
    expect(state.clues.has('clue-a')).toBe(true)
    expect(state.endings.has('end-a')).toBe(true)
    expect(state.completedChapters.has('ch1')).toBe(true)
    expect(events.map((e) => e.type)).toEqual([
      'variable_changed',
      'variable_changed',
      'clue_granted',
      'ending_unlocked',
      'chapter_completed',
    ])
  })

  it('已收录的线索、已解锁的结局、已完成的章节不重复产生事件', () => {
    const state = emptyState()
    state.clues.add('clue-a')
    state.endings.add('end-a')
    state.completedChapters.add('ch1')
    const events = applyEffects(
      [
        { kind: 'grant_clue', subject: 'clue-a', value: null },
        { kind: 'unlock_ending', subject: 'end-a', value: null },
        { kind: 'complete_chapter', subject: '', value: null },
      ],
      state,
      { chapterCode: 'ch1' },
    )
    expect(events).toEqual([])
  })

  it('关系变化被夹在配置的上下界内', () => {
    const state = emptyState()
    state.relationshipBounds.set(relationshipKey('char-a', 'trust'), { min: 0, max: 100, initial: 0 })
    const events = applyEffects([{ kind: 'change_relationship', subject: 'char-a:trust', value: 150 }], state, {
      chapterCode: 'ch1',
    })
    expect(state.relationships.get('char-a:trust')).toBe(100)
    expect(events).toEqual([
      { type: 'relationship_changed', characterId: 'char-a', kind: 'trust', delta: 150, value: 100 },
    ])
  })

  it('数值变量的增量从 0 起算；非数值变量禁止累加', () => {
    const state = emptyState()
    applyEffects([{ kind: 'add_variable', subject: 'n', value: 5 }], state, { chapterCode: 'ch1' })
    expect(state.variables.n).toBe(5)
    state.variables.s = 'text'
    expect(() =>
      applyEffects([{ kind: 'add_variable', subject: 's', value: 1 }], state, { chapterCode: 'ch1' }),
    ).toThrow(/已是非数值/)
  })

  it('非法效果值视为内容配置错误', () => {
    const state = emptyState()
    expect(() =>
      applyEffects([{ kind: 'set_variable', subject: 'x', value: { a: 1 } }], state, { chapterCode: 'ch1' }),
    ).toThrow(/必须是标量/)
    expect(() =>
      applyEffects([{ kind: 'add_variable', subject: 'x', value: 'NaN' }], state, { chapterCode: 'ch1' }),
    ).toThrow(/需要有限数值/)
    expect(() => applyEffects([{ kind: 'boom', subject: 'x', value: 1 }], state, { chapterCode: 'ch1' })).toThrow(
      /未知的效果类型/,
    )
  })
})
