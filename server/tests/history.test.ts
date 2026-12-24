/** 历史大事件只读接口：公开列表/详情、草稿隔离、缓存与 ETag、无写接口、内容指纹 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createClient, createRoleClient, createTestContext, errorCode } from './helpers'
import type { TestContext } from './helpers'

let ctx: TestContext

beforeAll(async () => {
  ctx = await createTestContext()
}, 120_000)

afterAll(async () => {
  await ctx.close()
})

const client = () => createClient(ctx)
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/

describe('历史大事件读取', () => {
  it('列表匿名可访问，只返回已发布条目并按日期倒序', async () => {
    const res = await client().request('GET', '/api/game/history/events', { anonymous: true })
    expect(res.status).toBe(200)
    expect(res.body.map((x: any) => x.id)).toEqual(['evt-palace', 'evt-treaty', 'evt-old'])
    expect(res.text).not.toContain('evt-draft')
    expect(res.text).not.toContain('未发布的草稿事件')

    const first = res.body[0]
    expect(Object.keys(first).sort()).toEqual(
      [
        'id',
        'title',
        'eventDate',
        'category',
        'importance',
        'summary',
        'image',
        'imageAlt',
        'relatedCharacters',
        'status',
        'eventStatus',
        'updatedAt',
      ].sort(),
    )
    expect(first).toMatchObject({
      id: 'evt-palace',
      title: '新皇宫落成',
      eventDate: '2026-12-23',
      category: 'royal',
      importance: 'national_major',
      summary: '新皇宫落成摘要',
      image: 'images/history/evt-palace.webp',
      imageAlt: '新皇宫落成插画',
      relatedCharacters: [{ id: 'char-a', name: '甲' }],
      status: 'published',
      eventStatus: 'occurred',
      updatedAt: '2026-12-23T00:00:00.000Z',
    })
    expect(first).not.toHaveProperty('content')
    expect(first).not.toHaveProperty('historicalSignificance')
    // 题注只在详情里；无图条目不带任何插画键
    expect(first).not.toHaveProperty('imageCaption')
    expect(res.body[1]).not.toHaveProperty('image')
    expect(res.body[1]).not.toHaveProperty('imageAlt')
    for (const item of res.body) {
      expect(item.eventDate).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(item.updatedAt).toMatch(ISO)
    }
  })

  it('详情返回完整字段，相关事件按声明顺序解析并跳过草稿、缺失、自引用与重复', async () => {
    const res = await client().request('GET', '/api/game/history/events/evt-palace', { anonymous: true })
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({
      id: 'evt-palace',
      title: '新皇宫落成',
      eventDate: '2026-12-23',
      category: 'royal',
      importance: 'national_major',
      summary: '新皇宫落成摘要',
      content: '新皇宫落成正文',
      historicalSignificance: '新皇宫落成历史意义',
      image: 'images/history/evt-palace.webp',
      imageAlt: '新皇宫落成插画',
      imageCaption: '插画题注',
      relatedCharacters: [{ id: 'char-a', name: '甲' }],
      status: 'published',
      eventStatus: 'occurred',
      createdAt: '2026-12-23T00:00:00.000Z',
      updatedAt: '2026-12-23T00:00:00.000Z',
    })
    // 只回传已发布且可解析的关联 id，草稿 id 也不泄露
    expect(res.body.relatedEventIds).toEqual(['evt-treaty', 'evt-old'])
    expect(res.text).not.toContain('evt-draft')
    expect(res.body.relatedEvents).toEqual([
      {
        id: 'evt-treaty',
        title: '枫国通商条约',
        eventDate: '2025-06-01',
        category: 'diplomacy',
        importance: 'national',
      },
      {
        id: 'evt-old',
        title: '旧日文化纪事',
        eventDate: '2024-05-01',
        category: 'culture',
        importance: 'record',
      },
    ])
    // 草稿标题/摘要/正文不会出现在详情中
    expect(res.text).not.toContain('未发布的草稿事件')
    expect(res.text).not.toContain('未发布的草稿事件摘要')
    expect(res.text).not.toContain('未发布的草稿事件正文')
  })

  it('无图条目的详情不带任何插画键', async () => {
    const res = await client().request('GET', '/api/game/history/events/evt-old', { anonymous: true })
    expect(res.status).toBe(200)
    expect(res.body).not.toHaveProperty('image')
    expect(res.body).not.toHaveProperty('imageAlt')
    expect(res.body).not.toHaveProperty('imageCaption')
  })

  it('草稿与不存在的事件一律 404，响应体完全一致', async () => {
    const c = client()
    const draft = await c.request('GET', '/api/game/history/events/evt-draft', { anonymous: true })
    const missing = await c.request('GET', '/api/game/history/events/no-such-event', { anonymous: true })
    expect(draft.status).toBe(404)
    expect(missing.status).toBe(404)
    expect(errorCode(draft)).toBe('NOT_FOUND')
    expect(errorCode(missing)).toBe('NOT_FOUND')
    expect(draft.body).toEqual(missing.body)
    expect(draft.text).toBe(missing.text)
    expect(draft.body.error.message).toBe('历史事件不存在')
  })

  it('列表与详情带短缓存与 ETag，命中 If-None-Match 返回 304 空体', async () => {
    const c = client()
    for (const path of ['/api/game/history/events', '/api/game/history/events/evt-old']) {
      const res = await c.request('GET', path, { anonymous: true })
      expect(res.status, path).toBe(200)
      expect(res.headers.get('cache-control')).toBe('public, max-age=60')
      const etag = res.headers.get('etag')
      expect(etag, path).toBeTruthy()

      const again = await c.request('GET', path, {
        anonymous: true,
        headers: { 'if-none-match': etag ?? '' },
      })
      expect(again.status).toBe(304)
      expect(again.text).toBe('')
    }
  })

  it('不提供任何写接口：作者角色写请求均为 404 且数据未被改动', async () => {
    const before = await ctx.db.query<{ count: number; title: string }>(
      `SELECT (SELECT count(*)::int FROM historical_events) AS count,
              (SELECT title FROM historical_events WHERE code = 'evt-old') AS title`,
    )
    const author = await createRoleClient(ctx, 'author')

    const post = await author.request('POST', '/api/game/history/events', {
      body: { id: 'evt-new', title: '伪造事件' },
    })
    expect(post.status).toBe(404)
    expect(errorCode(post)).toBe('NOT_FOUND')

    const put = await author.request('PUT', '/api/game/history/events/evt-old', {
      body: { title: '篡改标题' },
    })
    expect(put.status).toBe(404)
    expect(errorCode(put)).toBe('NOT_FOUND')

    const del = await author.request('DELETE', '/api/game/history/events/evt-old')
    expect(del.status).toBe(404)
    expect(errorCode(del)).toBe('NOT_FOUND')

    const after = await ctx.db.query<{ count: number; title: string }>(
      `SELECT (SELECT count(*)::int FROM historical_events) AS count,
              (SELECT title FROM historical_events WHERE code = 'evt-old') AS title`,
    )
    expect(after.rows[0]).toEqual(before.rows[0])
    expect(after.rows[0].title).toBe('旧日文化纪事')
  })

  it('修改历史事件后内容版本指纹变化', async () => {
    const c = client()
    const before = (await c.request('GET', '/api/game/content/version')).body.version
    expect(before).toMatch(/^[0-9a-f]{32}$/)

    await ctx.db.query(`UPDATE historical_events SET title = title || '（修订）', updated_at = now() WHERE code = 'evt-old'`)
    try {
      const changed = (await c.request('GET', '/api/game/content/version')).body.version
      expect(changed).not.toBe(before)
    } finally {
      await ctx.db.query(`UPDATE historical_events SET title = '旧日文化纪事' WHERE code = 'evt-old'`)
    }
    const restored = await ctx.db.query<{ title: string }>(
      `SELECT title FROM historical_events WHERE code = 'evt-old'`,
    )
    expect(restored.rows[0].title).toBe('旧日文化纪事')
  })
})
