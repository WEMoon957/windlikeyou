/**
 * 历史事件的纯函数选择器：排序、今日大事件、年份/分类筛选、相关事件解析。
 * 页面与 local / http 两套数据实现共用这里的规则，行为完全一致；全部有单测覆盖。
 */
import { HISTORY_CATEGORIES, historyImportanceRank } from './catalog'
import { eventYearOf, toLocalDateKey } from './date'
import type {
  HistoricalEvent,
  HistoricalEventSummary,
  RelatedHistoricalEvent,
} from './types'

type EventLike = Pick<HistoricalEvent, 'id' | 'eventDate' | 'importance'>
type PublishedLike = Pick<HistoricalEvent, 'status'>
type DatedLike = Pick<HistoricalEvent, 'eventDate'>

/** 把长文本按换行拆成段落（去掉空白段） */
export function splitParagraphs(text: string): string[] {
  return text
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean)
}

/** 摘要转单行纯文本：时间轴上折行显示，避免多段占满版面 */
export function joinParagraphs(text: string): string {
  return splitParagraphs(text).join(' ')
}

export function isPublished(event: PublishedLike): boolean {
  return event.status === 'published'
}

/** 完整档案 → 列表摘要（拷贝数组，避免调用方改动数据源） */
export function toEventSummary(event: HistoricalEvent): HistoricalEventSummary {
  return {
    id: event.id,
    title: event.title,
    eventDate: event.eventDate,
    category: event.category,
    importance: event.importance,
    summary: event.summary,
    // 有图必有替代文本：两者齐全才随摘要下发，与服务端 DTO 的省略规则一致
    ...(event.image && event.imageAlt ? { image: event.image, imageAlt: event.imageAlt } : {}),
    relatedCharacters: event.relatedCharacters.map((c) => ({ ...c })),
    status: event.status,
    eventStatus: event.eventStatus,
    updatedAt: event.updatedAt,
  }
}

/**
 * 编年倒序：发生日期晚者在前；同日按级别高者在前；再按 id 升序保证结果稳定。
 * 日期是 YYYY-MM-DD 定长字符串，直接比较即时间顺序，不经过时区。
 */
export function sortHistoricalEvents<T extends EventLike>(events: readonly T[]): T[] {
  return [...events].sort((a, b) => {
    if (a.eventDate !== b.eventDate) return a.eventDate < b.eventDate ? 1 : -1
    const rank = historyImportanceRank(b.importance) - historyImportanceRank(a.importance)
    if (rank !== 0) return rank
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })
}

/** 公开列表：只保留已发布条目，按编年倒序 */
export function publishedEvents(events: readonly HistoricalEvent[]): HistoricalEvent[] {
  return sortHistoricalEvents(events.filter(isPublished))
}

/**
 * 今日大事件：严格匹配设备本地日历日 YYYY-MM-DD。
 * 历史事件只在发生当天算「今日」；日期一换（哪怕过零点）就不再命中，绝不拿旧事件充数。
 * 同一天有多条时按级别、id 排序，第一条即今日主事件。
 */
export function pickTodayEvents<T extends EventLike & PublishedLike>(
  events: readonly T[],
  now: Date,
): T[] {
  const today = toLocalDateKey(now)
  return sortHistoricalEvents(events.filter((e) => e.status === 'published' && e.eventDate === today))
}

/** 已有事件覆盖的年份，倒序（用于年份筛选） */
export function listEventYears(events: readonly DatedLike[]): number[] {
  const years = new Set<number>()
  for (const event of events) {
    const year = eventYearOf(event.eventDate)
    if (year !== null) years.add(year)
  }
  return [...years].sort((a, b) => b - a)
}

export interface HistoryFilter {
  /** null 表示全部年份 */
  year: number | null
  /** null 表示全部分类 */
  category: string | null
}

export function filterHistoricalEvents<T extends Pick<HistoricalEvent, 'eventDate' | 'category'>>(
  events: readonly T[],
  filter: HistoryFilter,
): T[] {
  return events.filter((event) => {
    if (filter.year !== null && eventYearOf(event.eventDate) !== filter.year) return false
    if (filter.category !== null && event.category !== filter.category) return false
    return true
  })
}

export interface HistoryCategoryOption {
  id: string
  label: string
  count: number
}

/**
 * 分类筛选项：以目录为纲（八个门类始终可见，未命中时计数为 0），
 * 事件里出现的未登记分类追加在后，保证数据驱动、可扩展。
 */
export function categoryOptions(events: readonly Pick<HistoricalEvent, 'category'>[]): HistoryCategoryOption[] {
  const counts = new Map<string, number>()
  for (const event of events) counts.set(event.category, (counts.get(event.category) ?? 0) + 1)

  const options: HistoryCategoryOption[] = HISTORY_CATEGORIES.map((category) => ({
    id: category.id,
    label: category.label,
    count: counts.get(category.id) ?? 0,
  }))
  const known = new Set(HISTORY_CATEGORIES.map((c) => c.id))
  for (const [id, count] of counts) {
    if (!known.has(id)) options.push({ id, label: id, count })
  }
  return options
}

/**
 * 解析「相关事件」：按 relatedEventIds 声明的顺序，只保留已发布且存在的条目；
 * 自动去重并排除事件自身，草稿与缺失条目不会泄露。
 */
export function resolveRelatedEvents(
  event: Pick<HistoricalEvent, 'id' | 'relatedEventIds'>,
  pool: readonly HistoricalEvent[],
): RelatedHistoricalEvent[] {
  const byId = new Map<string, HistoricalEvent>()
  for (const candidate of pool) {
    if (candidate.status === 'published') byId.set(candidate.id, candidate)
  }
  const seen = new Set<string>([event.id])
  const related: RelatedHistoricalEvent[] = []
  for (const id of event.relatedEventIds) {
    if (seen.has(id)) continue
    const found = byId.get(id)
    if (!found) continue
    seen.add(id)
    related.push({
      id: found.id,
      title: found.title,
      eventDate: found.eventDate,
      category: found.category,
      importance: found.importance,
    })
  }
  return related
}
