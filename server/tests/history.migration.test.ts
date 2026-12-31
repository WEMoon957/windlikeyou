/** 0003 历史事件表与 0004 卷首插画列：正向应用、日期类型、插画约束、回滚表/记录/业务数据保留 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { runMigrations, rollbackMigration } from '../src/database/migrator'
import { createPgliteDatabase } from '../src/database/pglite'
import type { Database } from '../src/database/client'

let db: Database

beforeAll(async () => {
  db = await createPgliteDatabase()
}, 60_000)

afterAll(async () => {
  await db.close()
})

const ALL = [
  '0001_init.sql',
  '0002_story_visual.sql',
  '0003_historical_events.sql',
  '0004_historical_event_media.sql',
  '0005_p0_integrity_fixes.sql',
  '0006_clue_image_assets.sql',
  '0007_email_notify_purpose.sql',
  '0008_skills.sql',
  '0009_commerce.sql',
]

const appliedVersions = async () =>
  (await db.query<{ version: string }>('SELECT version FROM schema_migrations ORDER BY version')).rows.map(
    (r) => r.version,
  )

const tableExists = async (name: string) =>
  (
    await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public' AND table_name = $1`,
      [name],
    )
  ).rows[0].n > 0

const columnExists = async (name: string) =>
  (
    await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'historical_events' AND column_name = $1`,
      [name],
    )
  ).rows[0].n > 0

describe('0003_historical_events / 0004_historical_event_media 迁移与回滚', () => {
  it('首次迁移应用 0001–0009，表可写入、日期按 YYYY-MM-DD 返回、插画三列就位', async () => {
    const first = await runMigrations(db)
    expect(first.applied).toEqual(ALL)
    expect(await tableExists('historical_events')).toBe(true)
    expect(await columnExists('image')).toBe(true)
    expect(await columnExists('image_alt')).toBe(true)
    expect(await columnExists('image_caption')).toBe(true)

    await db.query(
      `INSERT INTO historical_events (code, title, event_date, category, importance, status)
       VALUES ('mig-event', '迁移测试事件', '2026-12-23', 'royal', 'national_major', 'published')`,
    )
    const { rows } = await db.query<{ event_date: string; raw_date: string }>(
      `SELECT to_char(event_date, 'YYYY-MM-DD') AS event_date, event_date::text AS raw_date
       FROM historical_events WHERE code = 'mig-event'`,
    )
    expect(rows[0].event_date).toBe('2026-12-23')
    expect(rows[0].raw_date).toBe('2026-12-23')
  })

  it('0004 约束：插画三列可空；有图必有替代文本，无图不得残留题注', async () => {
    // 无图：三列留空
    await db.query(
      `INSERT INTO historical_events (code, title, event_date, category, importance, status)
       VALUES ('mig-plain', '无图事件', '2026-01-01', 'culture', 'record', 'published')`,
    )
    // 有图 + 替代文本 + 题注
    await db.query(
      `INSERT INTO historical_events
         (code, title, event_date, category, importance, status, image, image_alt, image_caption)
       VALUES ('mig-art', '有图事件', '2026-01-02', 'royal', 'national', 'published',
               'images/history/mig-art.webp', '画面描述', '题注')`,
    )
    // 有图无替代文本 → 拒绝
    await expect(
      db.query(
        `INSERT INTO historical_events
           (code, title, event_date, category, importance, status, image)
         VALUES ('mig-no-alt', '缺替代文本', '2026-01-03', 'royal', 'record', 'published',
                 'images/history/mig-no-alt.webp')`,
      ),
    ).rejects.toThrow(/historical_events_image_alt_chk/)
    // 无图却有题注 → 拒绝
    await expect(
      db.query(
        `INSERT INTO historical_events
           (code, title, event_date, category, importance, status, image_caption)
         VALUES ('mig-orphan-caption', '无图题注', '2026-01-04', 'royal', 'record', 'published', '题注')`,
      ),
    ).rejects.toThrow(/historical_events_image_alt_chk/)
  })

  it('回滚 0004：先回滚 0009、0008、0007 与 0006，再撤插画三列；迁移记录只剩 0001–0003、历史事件行保留', async () => {
    const commerce = await rollbackMigration(db, '0009_commerce.sql')
    expect(commerce).toEqual({
      rolledBack: '0009_commerce.sql',
      remaining: ALL.slice(0, 8),
    })
    expect(await tableExists('commerce_products')).toBe(false)
    expect(await tableExists('player_entitlements')).toBe(false)

    const skills = await rollbackMigration(db, '0008_skills.sql')
    expect(skills).toEqual({
      rolledBack: '0008_skills.sql',
      remaining: ALL.slice(0, 7),
    })
    // 技能表随回滚消失，剧情条件与效果恢复原约束
    expect(await tableExists('story_skills')).toBe(false)
    expect(await tableExists('player_skills')).toBe(false)

    const topmost = await rollbackMigration(db, '0007_email_notify_purpose.sql')
    expect(topmost).toEqual({
      rolledBack: '0007_email_notify_purpose.sql',
      remaining: ALL.slice(0, 6),
    })

    const newest = await rollbackMigration(db, '0006_clue_image_assets.sql')
    expect(newest).toEqual({
      rolledBack: '0006_clue_image_assets.sql',
      remaining: ALL.slice(0, 5),
    })

    const latest = await rollbackMigration(db, '0005_p0_integrity_fixes.sql')
    expect(latest).toEqual({
      rolledBack: '0005_p0_integrity_fixes.sql',
      remaining: ALL.slice(0, 4),
    })

    const out = await rollbackMigration(db, '0004_historical_event_media.sql')
    expect(out).toEqual({
      rolledBack: '0004_historical_event_media.sql',
      remaining: ALL.slice(0, 3),
    })
    expect(await columnExists('image')).toBe(false)
    expect(await columnExists('image_alt')).toBe(false)
    expect(await columnExists('image_caption')).toBe(false)
    expect(await appliedVersions()).toEqual(ALL.slice(0, 3))

    const rows = await db.query<{ count: number }>('SELECT count(*)::int AS count FROM historical_events')
    expect(rows.rows[0].count).toBe(3)
  })

  it('回滚 0003：表消失、迁移记录只剩 0001/0002、stories 数据保留', async () => {
    await db.query(
      `INSERT INTO stories (slug, title, status) VALUES ('rollback-keep', '回滚保留故事', 'published')`,
    )

    const out = await rollbackMigration(db, '0003_historical_events.sql')
    expect(out).toEqual({
      rolledBack: '0003_historical_events.sql',
      remaining: ['0001_init.sql', '0002_story_visual.sql'],
    })
    expect(await tableExists('historical_events')).toBe(false)
    expect(await appliedVersions()).toEqual(['0001_init.sql', '0002_story_visual.sql'])

    const stories = await db.query<{ slug: string; title: string }>(
      `SELECT slug, title FROM stories WHERE slug = 'rollback-keep'`,
    )
    expect(stories.rows).toEqual([{ slug: 'rollback-keep', title: '回滚保留故事' }])
  })

  it('再次迁移只应用 0003–0009；已应用 0009 时回滚 0003 被拒绝', async () => {
    const again = await runMigrations(db)
    expect(again.applied).toEqual([
      '0003_historical_events.sql',
      '0004_historical_event_media.sql',
      '0005_p0_integrity_fixes.sql',
      '0006_clue_image_assets.sql',
      '0007_email_notify_purpose.sql',
      '0008_skills.sql',
      '0009_commerce.sql',
    ])
    expect(again.skipped).toEqual(['0001_init.sql', '0002_story_visual.sql'])
    expect(await tableExists('historical_events')).toBe(true)

    await expect(rollbackMigration(db, '0003_historical_events.sql')).rejects.toThrow(/最新/)
    expect(await appliedVersions()).toEqual(ALL)
  })

  it('回滚 0009/0008/0007/0006/0005/0004 后再次回滚被拒绝（尚未应用），缺少回滚脚本的版本与未知版本也报错', async () => {
    const commerce = await rollbackMigration(db, '0009_commerce.sql')
    expect(commerce.remaining).toEqual(ALL.slice(0, 8))

    const skills = await rollbackMigration(db, '0008_skills.sql')
    expect(skills.remaining).toEqual(ALL.slice(0, 7))

    const topmost = await rollbackMigration(db, '0007_email_notify_purpose.sql')
    expect(topmost.remaining).toEqual(ALL.slice(0, 6))

    const newest = await rollbackMigration(db, '0006_clue_image_assets.sql')
    expect(newest.remaining).toEqual(ALL.slice(0, 5))

    const latest = await rollbackMigration(db, '0005_p0_integrity_fixes.sql')
    expect(latest.remaining).toEqual(ALL.slice(0, 4))

    const out = await rollbackMigration(db, '0004_historical_event_media.sql')
    expect(out.remaining).toEqual(ALL.slice(0, 3))

    await expect(rollbackMigration(db, '0004_historical_event_media.sql')).rejects.toThrow(/尚未应用/)
    await expect(rollbackMigration(db, '0001_init.sql')).rejects.toThrow(/回滚/)
    await expect(rollbackMigration(db, '9999_unknown.sql')).rejects.toThrow(/未知/)
    expect(await appliedVersions()).toEqual(ALL.slice(0, 3))
  })
})
