/** 真实种子中的历史大事件：首条事件一致、幂等写入、引用校验与事务回滚 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { runMigrations } from '../src/database/migrator'
import { createPgliteDatabase } from '../src/database/pglite'
import type { Database } from '../src/database/client'
import { seedContent } from '../src/database/seedContent'
import type { SeedContent } from '../src/database/seedContent'
import { loadFrontendContent } from '../scripts/loadContent'

let db: Database
let content: SeedContent

const FIRST_ID = 'milinna-palace-move'

const eventRow = async () =>
  (
    await db.query<{
      id: string
      code: string
      title: string
      event_date: string
      category: string
      importance: string
      status: string
      event_status: string
      created_at: string
      updated_at: string
      related_characters: { id: string; name: string }[]
      image: string | null
      image_alt: string | null
      image_caption: string | null
    }>(
      `SELECT id, code, title, to_char(event_date, 'YYYY-MM-DD') AS event_date,
              category, importance, status, event_status, related_characters,
              image, image_alt, image_caption,
              to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at,
              to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS updated_at
       FROM historical_events WHERE code = $1`,
      [FIRST_ID],
    )
  ).rows[0]

beforeAll(async () => {
  db = await createPgliteDatabase()
  await runMigrations(db)
  content = await loadFrontendContent()
}, 180_000)

afterAll(async () => {
  await db.close()
})

describe('历史大事件真实种子', () => {
  it('前端数据包含首条事件且与设定一致', () => {
    const events = content.historicalEvents ?? []
    const first = events.find((e) => e.id === FIRST_ID)
    expect(first).toBeTruthy()
    expect(first).toMatchObject({
      id: 'milinna-palace-move',
      title: '芈琳娜乔迁新皇宫',
      eventDate: '2026-12-23',
      category: 'royal',
      importance: 'national_major',
      relatedCharacters: [{ id: 'mi-linna', name: '芈琳娜' }],
      status: 'published',
      eventStatus: 'occurred',
      relatedEventIds: [],
      image: 'images/history/milinna-palace-move.webp',
    })
    expect(first?.imageAlt?.trim().length).toBeGreaterThan(0)
    expect(first?.summary).toContain('正式乔迁新皇宫')
    expect(first?.historicalSignificance).toContain('重要见证')
  })

  it('种子写入唯一一条历史事件，日期无时区错位，时间戳取自数据', async () => {
    const counts = await db.withTransaction((tx) => seedContent(tx, content))
    expect(counts.historicalEvents).toBe(1)

    const all = await db.query<{ count: number }>('SELECT count(*)::int AS count FROM historical_events')
    expect(all.rows[0].count).toBe(1)

    const row = await eventRow()
    expect(row).toMatchObject({
      code: FIRST_ID,
      title: '芈琳娜乔迁新皇宫',
      event_date: '2026-12-23',
      category: 'royal',
      importance: 'national_major',
      status: 'published',
      event_status: 'occurred',
      related_characters: [{ id: 'mi-linna', name: '芈琳娜' }],
      image: 'images/history/milinna-palace-move.webp',
      image_caption: '乔迁新皇宫 · 宫名、规制与仪程史册未载，画面据已知形象绘制，不作实指',
      created_at: '2026-12-23T00:00:00.000Z',
      updated_at: '2026-12-23T00:00:00.000Z',
    })
    expect(row.image_alt?.trim().length).toBeGreaterThan(0)
    expect(row.id).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('重复执行种子：行 id、created_at、updated_at 不变且不产生重复行', async () => {
    const before = await eventRow()
    const counts = await db.withTransaction((tx) => seedContent(tx, content))
    expect(counts.historicalEvents).toBe(1)

    const after = await eventRow()
    expect(after.id).toBe(before.id)
    expect(after.created_at).toBe(before.created_at)
    expect(after.updated_at).toBe(before.updated_at)
    const all = await db.query<{ count: number }>('SELECT count(*)::int AS count FROM historical_events')
    expect(all.rows[0].count).toBe(1)
  })

  it('引用不存在的人物时报错并整体回滚', async () => {
    const before = await eventRow()
    const bad: SeedContent = {
      ...content,
      historicalEvents: (content.historicalEvents ?? []).map((e) =>
        e.id === FIRST_ID ? { ...e, title: '不应落库的标题', relatedCharacters: [{ id: 'ghost', name: '幽灵' }] } : e,
      ),
    }
    await expect(db.withTransaction((tx) => seedContent(tx, bad))).rejects.toThrow(
      '历史事件 milinna-palace-move 引用了不存在的人物 ghost',
    )
    const all = await db.query<{ count: number }>('SELECT count(*)::int AS count FROM historical_events')
    expect(all.rows[0].count).toBe(1)
    const after = await eventRow()
    expect(after.title).toBe(before.title)
    expect(after.title).toBe('芈琳娜乔迁新皇宫')
  })

  it('非法日期被拒绝（如 2026-02-30）', async () => {
    const bad: SeedContent = {
      ...content,
      historicalEvents: (content.historicalEvents ?? []).map((e) =>
        e.id === FIRST_ID ? { ...e, eventDate: '2026-02-30' } : e,
      ),
    }
    await expect(db.withTransaction((tx) => seedContent(tx, bad))).rejects.toThrow(/YYYY-MM-DD/)
    const all = await db.query<{ count: number }>('SELECT count(*)::int AS count FROM historical_events')
    expect(all.rows[0].count).toBe(1)
  })

  it('有插画却缺少替代文本时被拒绝并整体回滚', async () => {
    const before = await eventRow()
    const bad: SeedContent = {
      ...content,
      historicalEvents: (content.historicalEvents ?? []).map((e) =>
        e.id === FIRST_ID ? { ...e, title: '不应落库的标题', imageAlt: '' } : e,
      ),
    }
    await expect(db.withTransaction((tx) => seedContent(tx, bad))).rejects.toThrow(
      '历史事件 milinna-palace-move 有插画但缺少替代文本 imageAlt',
    )
    const after = await eventRow()
    expect(after.title).toBe(before.title)
    expect(after.image).toBe(before.image)
  })

  it('没有插画却填写题注时被拒绝并整体回滚', async () => {
    const before = await eventRow()
    const bad: SeedContent = {
      ...content,
      historicalEvents: (content.historicalEvents ?? []).map((e) =>
        e.id === FIRST_ID
          ? { ...e, title: '不应落库的标题', image: undefined, imageAlt: undefined, imageCaption: '无图题注' }
          : e,
      ),
    }
    await expect(db.withTransaction((tx) => seedContent(tx, bad))).rejects.toThrow(
      '历史事件 milinna-palace-move 没有插画却填写了 imageAlt 或 imageCaption',
    )
    const after = await eventRow()
    expect(after.title).toBe(before.title)
    expect(after.image_caption).toBe(before.image_caption)
  })
})
