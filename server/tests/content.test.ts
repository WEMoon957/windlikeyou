/** 内容只读接口：只返回已发布内容（AC-16）、短缓存与 ETag */
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createClient, createTestContext } from './helpers'
import type { TestContext } from './helpers'

let ctx: TestContext

beforeAll(async () => {
  ctx = await createTestContext()
}, 120_000)

afterAll(async () => {
  await ctx.close()
})

const client = () => createClient(ctx)

describe('内容读取', () => {
  it('章节、场景、线索、结局只返回已发布条目', async () => {
    const c = client()
    // 线索配图与结局插画：HTTP 模式必须把资产 id 一起返回
    await ctx.db.query("UPDATE story_clues SET image_asset_id = 'clue-lingxi-trace' WHERE code = 'clue-a'")
    await ctx.db.query("UPDATE story_endings SET illustration_asset_id = 'end-cover-a' WHERE code = 'end-a'")
    const chapters = (await c.request('GET', '/api/game/chapters')).body
    expect(chapters.map((x: any) => x.id).sort()).toEqual(['ch1', 'ch2'])
    expect(chapters.find((x: any) => x.id === 'ch1')).toMatchObject({ version: 1, playable: true, status: 'published' })

    const scenes = (await c.request('GET', '/api/game/scenes')).body
    expect(scenes.map((x: any) => x.id)).toEqual(['scene-x'])

    const clues = (await c.request('GET', '/api/game/clues')).body
    expect(clues.map((x: any) => x.id).sort()).toEqual(['clue-a', 'clue-b'])
    expect(clues.find((x: any) => x.id === 'clue-a').relatedCharacterIds).toEqual(['char-a'])
    expect(clues.find((x: any) => x.id === 'clue-a').sceneId).toBe('scene-x')
    // 线索配图：HTTP 模式必须带上 imageAssetId，否则前端拿不到图
    expect(clues.find((x: any) => x.id === 'clue-a').imageAssetId).toBe('clue-lingxi-trace')
    expect(clues.find((x: any) => x.id === 'clue-b').imageAssetId).toBeUndefined()

    const endings = (await c.request('GET', '/api/game/endings')).body
    expect(endings.map((x: any) => x.id)).toEqual(['end-a'])
    expect(endings.find((x: any) => x.id === 'end-a').illustrationAssetId).toBe('end-cover-a')

    const characters = (await c.request('GET', '/api/game/characters')).body
    expect(characters.map((x: any) => x.id)).toEqual(['char-a', 'char-b'])
  })

  it('待作者确认的占位只暴露标题', async () => {
    const res = await client().request('GET', '/api/game/pending-placeholders')
    expect(res.body).toEqual([{ id: 'ph-1', title: '待作者确认的设定', status: 'pending_author' }])
  })

  it('内容接口匿名可访问，且带短缓存与 ETag；命中 If-None-Match 返回 304', async () => {
    const c = client()
    const res = await c.request('GET', '/api/game/chapters', { anonymous: true })
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('public, max-age=60')
    const etag = res.headers.get('etag')
    expect(etag).toBeTruthy()

    const again = await c.request('GET', '/api/game/chapters', {
      anonymous: true,
      headers: { 'if-none-match': etag ?? '' },
    })
    expect(again.status).toBe(304)
    expect(again.text).toBe('')
  })

  it('内容版本指纹在内容不变时稳定', async () => {
    const c = client()
    const first = (await c.request('GET', '/api/game/content/version')).body
    const second = (await c.request('GET', '/api/game/content/version')).body
    expect(first.version).toMatch(/^[0-9a-f]{32}$/)
    expect(second.version).toBe(first.version)
  })

  it('未知接口返回 404，不泄露内部信息', async () => {
    const c = client()
    // /api 下的未知路径直接 404
    const outside = await c.request('GET', '/api/nope')
    expect(outside.status).toBe(404)
    expect(outside.body.error.code).toBe('NOT_FOUND')

    // /api/game 下的未知路径：未登录先 401（不暴露路由），已登录 404
    const anonymous = await c.request('GET', '/api/game/nope', { anonymous: true })
    expect(anonymous.status).toBe(401)
    await c.request('POST', '/api/game/session')
    const authed = await c.request('GET', '/api/game/nope')
    expect(authed.status).toBe(404)
    expect(authed.body.error.code).toBe('NOT_FOUND')
  })

  it('健康检查不依赖数据库连接状态以外的内部细节', async () => {
    const c = client()
    expect((await c.request('GET', '/health')).body).toEqual({ status: 'ok' })
    expect((await c.request('GET', '/api/health')).body).toEqual({ status: 'ok', db: 'ok' })
  })

  it('配置前端产物目录后，根路径返回首页、未匹配路径仍为 404', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'qf-public-'))
    await writeFile(path.join(dir, 'index.html'), '<!doctype html><title>枫国纪事</title>')
    const local = await createTestContext({}, { publicDir: dir })
    try {
      const c = createClient(local)
      const root = await c.request('GET', '/')
      expect(root.status).toBe(200)
      expect(root.headers.get('content-type')).toContain('text/html')
      expect(root.headers.get('cache-control')).toBe('no-store')
      expect(root.text).toContain('枫国纪事')
      expect((await c.request('GET', '/health')).body).toEqual({ status: 'ok' })
      expect((await c.request('GET', '/nope')).status).toBe(404)
    } finally {
      await local.close()
      await rm(dir, { recursive: true, force: true })
    }
  }, 120_000)
})
