/**
 * 历史大事件的分类与级别目录（数据驱动，可扩展）。
 *
 * 数据库只存分类 / 级别的编码（text），不做 CHECK 约束；新增一个门类只需在这里加一项，
 * 页面筛选、标签与详情都会自动识别。事件里出现但目录未登记的分类会原样显示编码，不丢数据。
 */
import type { HistoricalEventPhase } from './types'

export interface HistoryCategory {
  id: string
  label: string
}

/** 预留的八个门类，顺序即页面筛选的展示顺序 */
export const HISTORY_CATEGORIES: readonly HistoryCategory[] = [
  { id: 'royal', label: '皇室大事' },
  { id: 'national', label: '国家大事' },
  { id: 'personage', label: '人物纪事' },
  { id: 'ceremony', label: '庆典仪式' },
  { id: 'war_peace', label: '战争与和平' },
  { id: 'diplomacy', label: '外交事件' },
  { id: 'culture', label: '文化事件' },
  { id: 'world', label: '世界纪事' },
]

export interface HistoryImportanceLevel {
  id: string
  label: string
  /** 同一天有多条大事时，级别高者优先作为「今日大事件」；时间轴同日条目也按此排序 */
  rank: number
}

export const HISTORY_IMPORTANCE_LEVELS: readonly HistoryImportanceLevel[] = [
  { id: 'national_major', label: '国家级重大事件', rank: 4 },
  { id: 'national', label: '国家级事件', rank: 3 },
  { id: 'court', label: '宫廷事件', rank: 2 },
  { id: 'record', label: '一般纪事', rank: 1 },
]

export const HISTORY_PHASE_LABELS: Record<HistoricalEventPhase, string> = {
  occurred: '已发生',
  ongoing: '持续中',
  upcoming: '未发生',
}

/** 分类编码 → 中文标签；未登记的分类原样返回编码 */
export function historyCategoryLabel(category: string): string {
  return HISTORY_CATEGORIES.find((c) => c.id === category)?.label ?? category
}

/** 级别编码 → 中文标签；未登记的级别原样返回编码 */
export function historyImportanceLabel(importance: string): string {
  return HISTORY_IMPORTANCE_LEVELS.find((l) => l.id === importance)?.label ?? importance
}

/** 级别排序权重：未登记的级别排在所有已知级别之后（权重 0） */
export function historyImportanceRank(importance: string): number {
  return HISTORY_IMPORTANCE_LEVELS.find((l) => l.id === importance)?.rank ?? 0
}

export function historyPhaseLabel(phase: HistoricalEventPhase | string): string {
  return HISTORY_PHASE_LABELS[phase as HistoricalEventPhase] ?? phase
}
