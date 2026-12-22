/** 会话 Cookie 属性：SameSite / Secure 可配置，跨源部署（方案 B）需要 None; Secure */
import { describe, expect, it } from 'vitest'
import { loadConfig } from '../src/config'
import { sessionCookieAttrs } from '../src/middleware/session'
import { createClient, createTestContext } from './helpers'

describe('会话 Cookie 属性', () => {
  it('默认 Lax，且不带 Secure（非生产、明文请求）', () => {
    const config = loadConfig({ NODE_ENV: 'test' })
    expect(sessionCookieAttrs(config, false)).toEqual(['Path=/', 'HttpOnly', 'SameSite=Lax'])
  })

  it('SameSite=none 时强制带上 Secure', () => {
    const config = loadConfig({ NODE_ENV: 'test', SESSION_COOKIE_SAME_SITE: 'none' })
    expect(sessionCookieAttrs(config, false)).toEqual(['Path=/', 'HttpOnly', 'SameSite=None', 'Secure'])
  })

  it('SameSite=strict 时不带 Secure', () => {
    const config = loadConfig({ NODE_ENV: 'test', SESSION_COOKIE_SAME_SITE: 'strict' })
    expect(sessionCookieAttrs(config, false)).toEqual(['Path=/', 'HttpOnly', 'SameSite=Strict'])
  })

  it('SameSite=none 且 Secure=never 是无效组合，启动即失败', () => {
    expect(() =>
      loadConfig({ NODE_ENV: 'test', SESSION_COOKIE_SAME_SITE: 'none', SESSION_COOKIE_SECURE: 'never' }),
    ).toThrow(/SESSION_COOKIE_SECURE/)
  })

  it('签发与清除使用同一套属性（否则清不掉旧 Cookie）', () => {
    const config = loadConfig({ NODE_ENV: 'test', SESSION_COOKIE_SAME_SITE: 'none' })
    const attrs = sessionCookieAttrs(config, true)
    expect(attrs).toContain('SameSite=None')
    expect(attrs).toContain('Secure')
  })
})

describe('跨源部署下的会话 Cookie', () => {
  it('SameSite=None; Secure 时签发的 Cookie 可被浏览器接受', async () => {
    const ctx = await createTestContext({ SESSION_COOKIE_SAME_SITE: 'none' })
    try {
      const c = createClient(ctx)
      const res = await c.request('POST', '/api/game/session')
      expect(res.status).toBe(200)
      const cookie = res.headers.get('set-cookie') ?? ''
      expect(cookie).toContain('SameSite=None')
      expect(cookie).toContain('Secure')
      expect(cookie).toContain('HttpOnly')
    } finally {
      await ctx.close()
    }
  })

  it('SameSite=None 时跨站写请求仍受来源白名单约束', async () => {
    const ctx = await createTestContext({ SESSION_COOKIE_SAME_SITE: 'none' })
    try {
      const c = createClient(ctx)
      await c.request('POST', '/api/game/session')
      const res = await c.request('POST', '/api/game/me/advance', {
        headers: { origin: 'https://evil.example.com' },
        body: { chapterId: 'wusheng', chapterVersion: 1, nodeId: 'x', action: { type: 'continue' } },
      })
      expect(res.status).toBe(403)
      expect(res.body?.error?.code).toBe('FORBIDDEN')
    } finally {
      await ctx.close()
    }
  })
})

describe('会话令牌下发（独立 API 备用方案）', () => {
  it('默认不在响应体里下发令牌', async () => {
    const ctx = await createTestContext()
    try {
      const c = createClient(ctx)
      const res = await c.request('POST', '/api/game/session')
      expect(res.body.token).toBeUndefined()
    } finally {
      await ctx.close()
    }
  })

  it('开启后响应体带令牌，且该令牌可作为 Bearer 访问受保护接口', async () => {
    const ctx = await createTestContext({ SESSION_TOKEN_IN_BODY: '1' })
    try {
      const c = createClient(ctx)
      const res = await c.request('POST', '/api/game/session')
      expect(typeof res.body.token).toBe('string')
      expect(res.body.token.length).toBeGreaterThan(20)
      const profile = await createClient(ctx).request('GET', '/api/game/me/profile', {
        headers: { authorization: 'Bearer ' + res.body.token },
      })
      expect(profile.status).toBe(200)
      expect(profile.body.guestId).toBe(res.body.guestId)
    } finally {
      await ctx.close()
    }
  })

  it('开启后登出会话失效，令牌不再可用', async () => {
    const ctx = await createTestContext({ SESSION_TOKEN_IN_BODY: '1' })
    try {
      const c = createClient(ctx)
      const res = await c.request('POST', '/api/game/session')
      const token = res.body.token
      const out = await c.request('POST', '/api/game/auth/logout', { body: {} })
      expect(out.status).toBe(204)
      const after = await createClient(ctx).request('GET', '/api/game/me/profile', {
        headers: { authorization: 'Bearer ' + token },
      })
      expect(after.status).toBe(401)
    } finally {
      await ctx.close()
    }
  })
})

