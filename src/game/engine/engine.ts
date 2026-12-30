/**
 * 本地剧情求值引擎（纯函数）。
 * 与服务端 server/src/modules/advance/engine.ts 语义一致：
 * HTTP 模式以服务端为唯一权威，本地模式（线上纯前端）用同一套规则做原型级求值。
 */
import type { StoryCondition, StoryEffect } from '../content/story/types'

export type Scalar = string | number | boolean

export interface RelationshipBound {
  min: number
  max: number
  initial: number
}

export interface EngineState {
  variables: Record<string, Scalar>
  clues: Set<string>
  /** key 为 `${characterCode}:${kind}` */
  relationships: Map<string, number>
  completedChapters: Set<string>
  endings: Set<string>
  relationshipBounds: Map<string, RelationshipBound>
  /** 已获得的技能 code */
  skills: Set<string>
  /** 升级资源余额：key 为资源 code */
  resources: Map<string, number>
}

export type EngineEvent =
  | { type: 'variable_changed'; key: string; value: Scalar }
  | { type: 'clue_granted'; clueId: string }
  | { type: 'relationship_changed'; characterId: string; kind: string; delta: number; value: number }
  | { type: 'ending_unlocked'; endingId: string }
  | { type: 'chapter_completed'; chapterId: string }
  | { type: 'skill_unlocked'; skillId: string }
  | { type: 'resource_granted'; code: string; amount: number }

const DEFAULT_BOUND: RelationshipBound = { min: 0, max: 100, initial: 0 }

const compare = (left: unknown, operator: string, right: unknown): boolean => {
  switch (operator) {
    case 'eq':
      return left === right
    case 'ne':
      return left !== right
    case 'gt':
      return typeof left === 'number' && typeof right === 'number' && left > right
    case 'gte':
      return typeof left === 'number' && typeof right === 'number' && left >= right
    case 'lt':
      return typeof left === 'number' && typeof right === 'number' && left < right
    case 'lte':
      return typeof left === 'number' && typeof right === 'number' && left <= right
    default:
      throw new Error(`内容配置错误：未知的比较运算符 ${operator}`)
  }
}

export const relationshipKey = (characterCode: string, kind: string): string => `${characterCode}:${kind}`

export function evaluateCondition(condition: StoryCondition, state: EngineState): boolean {
  switch (condition.kind) {
    case 'variable':
      return compare(state.variables[condition.subject] ?? null, condition.operator, condition.value)
    case 'has_clue':
      return compare(state.clues.has(condition.subject), condition.operator, condition.value ?? true)
    case 'relationship': {
      const bound = state.relationshipBounds.get(condition.subject) ?? DEFAULT_BOUND
      const current = state.relationships.get(condition.subject) ?? bound.initial
      return compare(current, condition.operator, condition.value)
    }
    case 'chapter_completed':
      return compare(state.completedChapters.has(condition.subject), condition.operator, condition.value ?? true)
    case 'has_skill':
      return compare(state.skills.has(condition.subject), condition.operator, condition.value ?? true)
    default:
      throw new Error(`内容配置错误：未知的条件类型 ${condition.kind}`)
  }
}

/** 同一归属下的条件全部满足才通过（AND） */
export function evaluateConditions(conditions: StoryCondition[], state: EngineState): boolean {
  return conditions.every((c) => evaluateCondition(c, state))
}

const isScalar = (value: unknown): value is Scalar =>
  typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'

const asNumber = (value: unknown, what: string): number => {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`内容配置错误：${what} 需要有限数值`)
  }
  return value
}

/**
 * 按顺序应用效果并直接修改 state；返回本次产生的事件。
 * 已收录的线索、已解锁的结局、已完成的章节不会重复产生事件（幂等）。
 */
export function applyEffects(
  effects: StoryEffect[],
  state: EngineState,
  context: { chapterCode: string; knownClueIds?: ReadonlySet<string> },
): EngineEvent[] {
  const events: EngineEvent[] = []

  for (const effect of effects) {
    switch (effect.kind) {
      case 'set_variable': {
        if (!isScalar(effect.value)) throw new Error(`内容配置错误：变量 ${effect.subject} 的值必须是标量`)
        state.variables[effect.subject] = effect.value
        events.push({ type: 'variable_changed', key: effect.subject, value: effect.value })
        break
      }
      case 'add_variable': {
        const delta = asNumber(effect.value, `变量 ${effect.subject} 的增量`)
        const current = state.variables[effect.subject]
        if (current !== undefined && typeof current !== 'number') {
          throw new Error(`内容配置错误：变量 ${effect.subject} 已是非数值，不能累加`)
        }
        const next = (current ?? 0) + delta
        state.variables[effect.subject] = next
        events.push({ type: 'variable_changed', key: effect.subject, value: next })
        break
      }
      case 'grant_clue': {
        // 与服务端一致：发放不存在的线索属于内容配置错误，必须当场暴露而不是静默计入统计
        if (context.knownClueIds && !context.knownClueIds.has(effect.subject)) {
          throw new Error(`内容配置错误：发放了不存在的线索 ${effect.subject}`)
        }
        if (!state.clues.has(effect.subject)) {
          state.clues.add(effect.subject)
          events.push({ type: 'clue_granted', clueId: effect.subject })
        }
        break
      }
      case 'change_relationship': {
        const delta = asNumber(effect.value, `关系 ${effect.subject} 的变化量`)
        const bound = state.relationshipBounds.get(effect.subject) ?? DEFAULT_BOUND
        const current = state.relationships.get(effect.subject) ?? bound.initial
        const next = Math.min(bound.max, Math.max(bound.min, current + delta))
        state.relationships.set(effect.subject, next)
        const separator = effect.subject.indexOf(':')
        events.push({
          type: 'relationship_changed',
          characterId: effect.subject.slice(0, separator),
          kind: effect.subject.slice(separator + 1),
          delta,
          value: next,
        })
        break
      }
      case 'unlock_ending': {
        if (!state.endings.has(effect.subject)) {
          state.endings.add(effect.subject)
          events.push({ type: 'ending_unlocked', endingId: effect.subject })
        }
        break
      }
      case 'complete_chapter': {
        const code = effect.subject || context.chapterCode
        if (!state.completedChapters.has(code)) {
          state.completedChapters.add(code)
          events.push({ type: 'chapter_completed', chapterId: code })
        }
        break
      }
      case 'unlock_skill': {
        // 已获得的技能不重复解锁（幂等）
        if (!state.skills.has(effect.subject)) {
          state.skills.add(effect.subject)
          events.push({ type: 'skill_unlocked', skillId: effect.subject })
        }
        break
      }
      case 'grant_resource': {
        const amount = asNumber(effect.value, `资源 ${effect.subject} 的数量`)
        const current = state.resources.get(effect.subject) ?? 0
        const next = current + amount
        if (next < 0) throw new Error(`内容配置错误：资源 ${effect.subject} 不足以扣除 ${-amount}`)
        state.resources.set(effect.subject, next)
        events.push({ type: 'resource_granted', code: effect.subject, amount })
        break
      }
      default:
        throw new Error(`内容配置错误：未知的效果类型 ${(effect as { kind: string }).kind}`)
    }
  }

  return events
}
