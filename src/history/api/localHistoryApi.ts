/**
 * local 模式实现：直接读取仓库内维护的历史档案（src/data/historicalEvents.ts），
 * 规则（过滤草稿、编年倒序、相关事件解析）与 http 模式完全一致。
 */
import { historicalEvents } from '../../data/historicalEvents'
import { publishedEvents, resolveRelatedEvents, toEventSummary } from '../selectors'
import type { HistoricalEvent, HistoricalEventDetail, HistoricalEventSummary } from '../types'
import type { HistoryApi } from './contract'

export interface LocalHistoryApiOptions {
  source?: readonly HistoricalEvent[]
}

/** 深拷贝一条档案，避免调用方改动返回对象时污染数据源 */
function cloneEvent(event: HistoricalEvent): HistoricalEvent {
  return {
    ...event,
    relatedCharacters: event.relatedCharacters.map((c) => ({ ...c })),
    relatedEventIds: [...event.relatedEventIds],
  }
}

export function createLocalHistoryApi(options: LocalHistoryApiOptions = {}): HistoryApi {
  const source = options.source ?? historicalEvents

  return {
    async listEvents(): Promise<HistoricalEventSummary[]> {
      return publishedEvents(source).map(toEventSummary)
    },

    async getEvent(id: string): Promise<HistoricalEventDetail | null> {
      const found = source.find((event) => event.id === id && event.status === 'published')
      if (!found) return null
      const relatedEvents = resolveRelatedEvents(found, source).map((related) => ({ ...related }))
      return {
        ...cloneEvent(found),
        // 与 http 模式一致：只保留已发布且可解析的关联 id，草稿与缺失项不泄露
        relatedEventIds: relatedEvents.map((related) => related.id),
        relatedEvents,
      }
    },
  }
}
