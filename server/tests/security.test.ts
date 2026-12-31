/** 安全边界：CSRF/Origin、限流（AC-14）、请求体限制、审计不可篡改、迁移可重复执行 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createPgliteDatabase } from '../src/database/pglite'
import { runMigrations } from '../src/database/migrator'
import { createClient, createTestContext, errorCode } from './helpers'
import type { TestContext } from './helpers'

let ctx: TestContext

beforeAll(async () => {
  ctx = await createTestContext()
}, 120_000)

afterAll(async () => {
  await ctx.close()
})

const host = () => new URL(ctx.baseUrl).host

describe('CSRF 与来源校验', () => {
  it('跨站写请求被拒绝', async () => {
    const res = await createClient(ctx).request('POST', '/api/game/session', {
      headers: { 'sec-fetch-site': 'cross-site' },
    })
    expect(res.status).toBe(403)
    expect(errorCode(res)).toBe('FORBIDDEN')
  })

  it('Origin 与 Host 不一致的写请求被拒绝', async () => {
    const res = await createClient(ctx).request('POST', '/api/game/session', {
      headers: { origin: 'https://evil.example' },
    })
    expect(res.status).toBe(403)
    expect(errorCode(res)).toBe('FORBIDDEN')

    const invalid = await createClient(ctx).request('POST', '/api/game/session', { headers: { origin: 'not-a-url' } })
    expect(invalid.status).toBe(403)
  })

  it('同源写请求与无 Origin 的非浏览器请求放行', async () => {
    const sameOrigin = await createClient(ctx).request('POST', '/api/game/session', {
      headers: { origin: ctx.baseUrl },
    })
    expect(sameOrigin.status).toBe(200)
    const noOrigin = await createClient(ctx).request('POST', '/api/game/session')
    expect(noOrigin.status).toBe(200)
    expect(host()).toBeTruthy()
  })

  it('白名单来源可写（独立 API 备用方案）', async () => {
    const local = await createTestContext({ ALLOWED_ORIGINS: 'https://game.example.com' })
    try {
      const allowed = await createClient(local).request('POST', '/api/game/session', {
        headers: { origin: 'https://game.example.com' },
      })
      expect(allowed.status).toBe(200)
      const denied = await createClient(local).request('POST', '/api/game/session', {
        headers: { origin: 'https://other.example.com' },
      })
      expect(denied.status).toBe(403)
    } finally {
      await local.close()
    }
  }, 120_000)
})

describe('请求体校验', () => {
  it('非法 JSON 返回 400', async () => {
    const res = await createClient(ctx).request('POST', '/api/game/session', { raw: '{' })
    expect(res.status).toBe(400)
    expect(errorCode(res)).toBe('VALIDATION_FAILED')
  })

  it('超过 512 KB 的请求体返回 413', async () => {
    const res = await createClient(ctx).request('POST', '/api/game/session', {
      raw: JSON.stringify({ pad: 'x'.repeat(600 * 1024) }),
    })
    expect(res.status).toBe(413)
    expect(res.body.error.message).toBe('请求体过大')
  })
})

describe('限流（AC-14）', () => {
  it('超过阈值返回 429 与 Retry-After', async () => {
    const local = await createTestContext({ RATE_LIMIT_ENABLED: '1' })
    try {
      const c = createClient(local)
      const statuses: number[] = []
      for (let i = 0; i < 11; i++) {
        const res = await c.request('POST', '/api/game/auth/code', {
          body: { email: `rl-${i}@example.com`, purpose: 'register' },
        })
        statuses.push(res.status)
        if (res.status === 429) {
          expect(errorCode(res)).toBe('RATE_LIMITED')
          expect(res.body.error.retryable).toBe(true)
          expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(0)
        }
      }
      expect(statuses.slice(0, 10).every((s) => s === 202)).toBe(true)
      expect(statuses[10]).toBe(429)
    } finally {
      await local.close()
    }
  }, 120_000)
})

describe('审计与迁移的完整性', () => {
  it('审计日志只追加：更新与删除均被数据库拒绝（AC-17）', async () => {
    const c = createClient(ctx)
    const session = await c.request('POST', '/api/game/session')
    const inserted = await ctx.db.query<{ id: string }>(
      `INSERT INTO admin_audit_logs (actor_user_id, action, entity_type, entity_id)
       VALUES ($1, 'create', 'chapter', 'ch1') RETURNING id`,
      [session.body.guestId],
    )
    const id = inserted.rows[0].id

    await expect(ctx.db.query('UPDATE admin_audit_logs SET entity_id = $2 WHERE id = $1', [id, 'hacked'])).rejects.toThrow(
      /只追加/,
    )
    await expect(ctx.db.query('DELETE FROM admin_audit_logs WHERE id = $1', [id])).rejects.toThrow(/只追加/)
  })

  it('迁移可重复执行；历史迁移被改动时报错而不是静默重跑', async () => {
    const db = await createPgliteDatabase()
    try {
      const first = await runMigrations(db)
      const all = [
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
      expect(first.applied).toEqual(all)
      const second = await runMigrations(db)
      expect(second.applied).toEqual([])
      expect(second.skipped).toEqual(all)

      await db.query("UPDATE schema_migrations SET checksum = 'tampered' WHERE version = '0001_init.sql'")
      await expect(runMigrations(db)).rejects.toThrow(/checksum 不匹配/)
    } finally {
      await db.close()
    }
  }, 120_000)
})
