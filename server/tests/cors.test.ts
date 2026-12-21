import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createClient, createTestContext } from './helpers'
import type { TestContext } from './helpers'

const ORIGIN = 'https://game.example.com'

describe('跨源访问（独立 API 备用方案）', () => {
  let ctx: TestContext
  beforeAll(async () => {
    ctx = await createTestContext({ ALLOWED_ORIGINS: ORIGIN })
  })
  afterAll(async () => {
    await ctx.close()
  })

  it('白名单来源的读请求带 CORS 头并允许携带 Cookie', async () => {
    const res = await createClient(ctx).request('GET', '/api/game/chapters', {
      anonymous: true,
      headers: { origin: ORIGIN },
    })
    expect(res.status).toBe(200)
    expect(res.headers.get('access-control-allow-origin')).toBe(ORIGIN)
    expect(res.headers.get('access-control-allow-credentials')).toBe('true')
    expect(res.headers.get('vary')).toContain('Origin')
  })

  it('预检请求直接应答，不进入业务路由', async () => {
    const res = await createClient(ctx).request('OPTIONS', '/api/game/session', {
      anonymous: true,
      headers: { origin: ORIGIN, 'access-control-request-method': 'POST' },
    })
    expect(res.status).toBe(204)
    expect(res.headers.get('access-control-allow-methods')).toContain('POST')
    expect(res.headers.get('access-control-allow-headers')).toContain('Idempotency-Key')
  })

  it('非白名单来源不下发 CORS 头，写请求仍被来源校验拒绝', async () => {
    const client = createClient(ctx)
    const read = await client.request('GET', '/api/game/chapters', {
      anonymous: true,
      headers: { origin: 'https://evil.example.com' },
    })
    expect(read.headers.get('access-control-allow-origin')).toBeNull()

    const write = await client.request('POST', '/api/game/session', {
      anonymous: true,
      headers: { origin: 'https://evil.example.com' },
      key: 'cors-evil-1',
    })
    expect(write.status).toBe(403)
  })

  it('白名单来源的写请求可以创建会话', async () => {
    const res = await createClient(ctx).request('POST', '/api/game/session', {
      anonymous: true,
      headers: { origin: ORIGIN },
      key: 'cors-session-1',
    })
    expect(res.status).toBeLessThan(400)
    expect(res.headers.get('access-control-allow-origin')).toBe(ORIGIN)
  })
})
