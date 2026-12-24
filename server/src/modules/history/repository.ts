import type { Queryable } from '../../database/client'

/** 与前端 src/history/types.ts 对齐（id 即 code） */
export type HistoricalEventStatus = 'draft' | 'published'
export type HistoricalEventPhase = 'occurred' | 'ongoing' | 'upcoming'

export interface HistoricalEventCharacterDto {
  id: string
  name: string
}

/** 时间轴 / 列表条目：不含长正文 */
export interface HistoricalEventSummaryDto {
  id: string
  title: string
  /** YYYY-MM-DD，公历日期字符串（不经过时区换算） */
  eventDate: string
  category: string
  importance: string
  summary: string
  /** 卷首插画：相对站点根目录的路径；无图时两字段都不出现 */
  image?: string
  imageAlt?: string
  relatedCharacters: HistoricalEventCharacterDto[]
  status: HistoricalEventStatus
  eventStatus: HistoricalEventPhase
  updatedAt: string
}

/** 详情页「相关事件」条目：只解析已发布且存在的目标 */
export interface RelatedHistoricalEventDto {
  id: string
  title: string
  eventDate: string
  category: string
  importance: string
}

export interface HistoricalEventDetailDto extends HistoricalEventSummaryDto {
  content: string
  historicalSignificance: string
  /** 插画题注：有图且填写了题注时才出现 */
  imageCaption?: string
  relatedEventIds: string[]
  createdAt: string
  relatedEvents: RelatedHistoricalEventDto[]
}

interface SummaryRow {
  code: string
  title: string
  event_date: string
  category: string
  importance: string
  summary: string
  image: string | null
  image_alt: string | null
  related_characters: unknown
  status: HistoricalEventStatus
  event_status: HistoricalEventPhase
  updated_at: string
}

interface DetailRow extends SummaryRow {
  content: string
  historical_significance: string
  image_caption: string | null
  related_event_ids: unknown
  created_at: string
}

/** 插画字段：有图才下发（数据库约束保证此时必有替代文本），无图时省略键 */
const imageFields = (row: { image: string | null; image_alt: string | null }) =>
  row.image ? { image: row.image, imageAlt: row.image_alt ?? '' } : {}

interface RelatedRow {
  code: string
  title: string
  event_date: string
  category: string
  importance: string
}

const ISO_UTC = `'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'`

const toRelatedCharacters = (value: unknown): HistoricalEventCharacterDto[] => {
  if (!Array.isArray(value)) return []
  const out: HistoricalEventCharacterDto[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const id = (item as { id?: unknown }).id
    const name = (item as { name?: unknown }).name
    if (typeof id === 'string' && typeof name === 'string') out.push({ id, name })
  }
  return out
}

/** 公开列表：只返回已发布且未软删除的条目，按发生日期倒序、同日按 code 升序 */
export async function listHistoricalEvents(db: Queryable): Promise<HistoricalEventSummaryDto[]> {
  const { rows } = await db.query<SummaryRow>(
    `SELECT he.code, he.title, to_char(he.event_date, 'YYYY-MM-DD') AS event_date,
            he.category, he.importance, he.summary, he.image, he.image_alt, he.related_characters,
            he.status, he.event_status,
            to_char(he.updated_at AT TIME ZONE 'UTC', ${ISO_UTC}) AS updated_at
     FROM historical_events he
     WHERE he.status = 'published' AND he.deleted_at IS NULL
     ORDER BY he.event_date DESC, he.code ASC`,
  )
  return rows.map((r) => ({
    id: r.code,
    title: r.title,
    eventDate: r.event_date,
    category: r.category,
    importance: r.importance,
    summary: r.summary,
    ...imageFields(r),
    relatedCharacters: toRelatedCharacters(r.related_characters),
    status: r.status,
    eventStatus: r.event_status,
    updatedAt: r.updated_at,
  }))
}

/** 公开详情：草稿、软删除与不存在一律返回 null；相关事件只解析已发布且存在的条目 */
export async function getHistoricalEvent(db: Queryable, id: string): Promise<HistoricalEventDetailDto | null> {
  const { rows } = await db.query<DetailRow>(
    `SELECT he.code, he.title, to_char(he.event_date, 'YYYY-MM-DD') AS event_date,
            he.category, he.importance, he.summary, he.content, he.historical_significance,
            he.image, he.image_alt, he.image_caption,
            he.related_characters, he.related_event_ids, he.status, he.event_status,
            to_char(he.created_at AT TIME ZONE 'UTC', ${ISO_UTC}) AS created_at,
            to_char(he.updated_at AT TIME ZONE 'UTC', ${ISO_UTC}) AS updated_at
     FROM historical_events he
     WHERE he.code = $1 AND he.status = 'published' AND he.deleted_at IS NULL`,
    [id],
  )
  const row = rows[0]
  if (!row) return null

  const relatedEventIds = Array.isArray(row.related_event_ids)
    ? row.related_event_ids.filter((value): value is string => typeof value === 'string')
    : []

  // 声明顺序解析、去重并排除自身；只查询已发布且未软删除的目标
  const candidates: string[] = []
  const seen = new Set<string>([row.code])
  for (const relatedId of relatedEventIds) {
    if (seen.has(relatedId)) continue
    seen.add(relatedId)
    candidates.push(relatedId)
  }

  let relatedEvents: RelatedHistoricalEventDto[] = []
  if (candidates.length > 0) {
    const related = await db.query<RelatedRow>(
      `SELECT he.code, he.title, to_char(he.event_date, 'YYYY-MM-DD') AS event_date,
              he.category, he.importance
       FROM historical_events he
       WHERE he.code = ANY($1::text[]) AND he.status = 'published' AND he.deleted_at IS NULL`,
      [candidates],
    )
    const byCode = new Map(related.rows.map((r) => [r.code, r]))
    relatedEvents = []
    for (const relatedId of candidates) {
      const found = byCode.get(relatedId)
      if (!found) continue
      relatedEvents.push({
        id: found.code,
        title: found.title,
        eventDate: found.event_date,
        category: found.category,
        importance: found.importance,
      })
    }
  }

  return {
    id: row.code,
    title: row.title,
    eventDate: row.event_date,
    category: row.category,
    importance: row.importance,
    summary: row.summary,
    content: row.content,
    historicalSignificance: row.historical_significance,
    ...imageFields(row),
    ...(row.image_caption ? { imageCaption: row.image_caption } : {}),
    relatedCharacters: toRelatedCharacters(row.related_characters),
    // 只回传已发布且可解析的关联 id：草稿、缺失与自引用不随详情泄露
    relatedEventIds: relatedEvents.map((related) => related.id),
    status: row.status,
    eventStatus: row.event_status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    relatedEvents,
  }
}
