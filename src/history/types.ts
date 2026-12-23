/**
 * 历史大事件的数据模型（前端、服务端种子共用）。
 *
 * - eventDate 使用 YYYY-MM-DD 公历日期字符串，不经过 Date 时区换算，避免日期错位；
 * - status 是发布状态（公开读取只返回 published），eventStatus 是事件本身是否已经发生；
 * - 条目正式发布后应永久留档，不随页面改版删除。
 */

/** 发布状态：公开接口只返回 published */
export type HistoricalEventStatus = 'draft' | 'published'

/** 事件状态：是否已经发生 */
export type HistoricalEventPhase = 'occurred' | 'ongoing' | 'upcoming'

/** 关联人物：id 对应人物志（/characters/:id），name 为入册时的姓名快照 */
export interface HistoricalEventCharacter {
  id: string
  name: string
}

/** 一条完整的历史大事件档案 */
export interface HistoricalEvent {
  id: string
  title: string
  /** 发生日期（YYYY-MM-DD，公历，无时区） */
  eventDate: string
  /** 分类编码，见 src/history/catalog.ts 的 HISTORY_CATEGORIES */
  category: string
  /** 事件级别编码，见 src/history/catalog.ts 的 HISTORY_IMPORTANCE_LEVELS */
  importance: string
  summary: string
  /** 完整事件描述，段落之间以换行分隔 */
  content: string
  historicalSignificance: string
  relatedCharacters: HistoricalEventCharacter[]
  /** 相关事件 id；公开读取时只解析已发布且存在的条目 */
  relatedEventIds: string[]
  status: HistoricalEventStatus
  eventStatus: HistoricalEventPhase
  createdAt: string
  updatedAt: string
}

/** 时间轴 / 列表条目：不含长正文，供首页与筛选使用 */
export interface HistoricalEventSummary {
  id: string
  title: string
  eventDate: string
  category: string
  importance: string
  summary: string
  relatedCharacters: HistoricalEventCharacter[]
  status: HistoricalEventStatus
  eventStatus: HistoricalEventPhase
  updatedAt: string
}

/** 详情页「相关事件」条目 */
export interface RelatedHistoricalEvent {
  id: string
  title: string
  eventDate: string
  category: string
  importance: string
}

/** 详情档案：完整字段 + 已解析的相关事件 */
export interface HistoricalEventDetail extends HistoricalEvent {
  relatedEvents: RelatedHistoricalEvent[]
}
