/** HTTP 实现：会话 Cookie、幂等键、错误映射与响应整形 */
import { describe, expect, it } from 'vitest'
import { createHttpGameApi, GameApiError } from '../api/httpGameApi'
import { createTokenStore } from '../api/tokenStore'

interface Call {
  url: string
  method: string
  headers: Record<string, string>
  body: unknown
  credentials?: string
}

const makeApi = (handler: (call: Call) => Response) => {
  const calls: Call[] = []
  const api = createHttpGameApi({
    baseUrl: 'https://api.example.com/',
    makeIdempotencyKey: () => 'test-key-0001',
    fetchImpl: (async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const call: Call = {
        url: String(input),
        method: init.method ?? 'GET',
        headers: (init.headers ?? {}) as Record<string, string>,
        body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body,
        credentials: init.credentials,
      }
      calls.push(call)
      return handler(call)
    }) as typeof fetch,
  })
  return { api, calls }
}

const ok = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

describe('HTTP 游戏接口', () => {
  it('模式为 http，会话请求带 Cookie 凭据', async () => {
    const { api, calls } = makeApi(() => ok({ guestId: 'g1', createdAt: '2026-12-21T00:00:00Z', account: null }))
    expect(api.mode).toBe('http')
    const session = await api.getSession()
    expect(session.guestId).toBe('g1')
    expect(calls[0]).toMatchObject({
      url: 'https://api.example.com/api/game/session',
      method: 'POST',
      credentials: 'include',
    })
    expect(calls[0].headers['content-type']).toBe('application/json')
  })

  it('写接口携带幂等键；覆盖存档必须显式 overwrite', async () => {
    const { api, calls } = makeApi(() => ok({ slot: 1, name: '存档' }))
    await api.createSave(1, '存档', true)
    expect(calls[0].url).toBe('https://api.example.com/api/game/me/saves/1')
    expect(calls[0].method).toBe('PUT')
    expect(calls[0].headers['idempotency-key']).toBe('test-key-0001')
    expect(calls[0].body).toEqual({ name: '存档', overwrite: true })

    await api.createSave(2)
    expect(calls[1].body).toEqual({})
  })

  it('服务端错误映射为 GameApiError，保留错误码与详情', async () => {
    const { api } = makeApi(() =>
      ok(
        {
          error: {
            code: 'STALE_CONTENT_VERSION',
            message: '章节内容已更新，请刷新后继续',
            details: { currentVersion: 2 },
            retryable: false,
          },
        },
        409,
      ),
    )
    await expect(api.advance({ chapterId: 'ch1', chapterVersion: 1, nodeId: 'start', action: { type: 'continue' } })).rejects.toMatchObject({
      name: 'GameApiError',
      code: 'STALE_CONTENT_VERSION',
      status: 409,
      details: { currentVersion: 2 },
    })
  })

  it('非 JSON 错误响应退化为通用错误；5xx 标记为可重试', async () => {
    const { api } = makeApi(() => new Response('<html>bad gateway</html>', { status: 502 }))
    const error = await api.getProfile().catch((e: unknown) => e)
    expect(error).toBeInstanceOf(GameApiError)
    expect((error as GameApiError).code).toBe('HTTP_502')
    expect((error as GameApiError).retryable).toBe(true)
  })

  it('网络异常映射为可重试的本地化 NETWORK_ERROR', async () => {
    const { api } = makeApi(() => {
      throw new TypeError('Failed to fetch')
    })
    const error = await api.getProfile().catch((e: unknown) => e)
    expect(error).toBeInstanceOf(GameApiError)
    expect(error).toMatchObject({
      code: 'NETWORK_ERROR',
      status: 0,
      retryable: true,
      message: '无法连接游戏服务，请检查网络后重试',
    })
  })

  it('204 响应不解析正文', async () => {
    const { api } = makeApi(() => new Response(null, { status: 204 }))
    await expect(api.logout()).resolves.toBeUndefined()
  })

  it('读取存档把服务端结构整形为扁平存档并保留提示字段', async () => {
    const { api } = makeApi(() =>
      ok({
        save: { slot: 1, name: '存档', chapterId: 'ch1', chapterVersion: 1, nodeId: 'mid', variables: {}, collectedClueIds: [], createdAt: 'a', updatedAt: 'b' },
        contentUpdated: true,
        cluesSkipped: 2,
      }),
    )
    const save = await api.loadSave(1)
    expect(save).toMatchObject({ slot: 1, nodeId: 'mid', contentUpdated: true, cluesSkipped: 2 })
  })

  it('已发放线索取 clueIds 字段', async () => {
    const { api } = makeApi(() => ok({ clueIds: ['clue-a'] }))
    await expect(api.listMyClues()).resolves.toEqual(['clue-a'])
  })

  it('HTTP 模式不提供手动收录与占位绑定', async () => {
    const { api } = makeApi(() => ok({}))
    await expect(api.collectClue('clue-a')).rejects.toThrow(/剧情事件/)
    await expect(api.bindAccount('a@b.co')).rejects.toThrow(/HTTP 模式/)
  })

  it('注销账号时携带密码', async () => {
    const { api, calls } = makeApi(() => new Response(null, { status: 204 }))
    await api.resetAll('passw0rd123')
    expect(calls[0].method).toBe('DELETE')
    expect(calls[0].body).toEqual({ password: 'passw0rd123' })
  })
})

describe('HTTP 模式的 Bearer 备用鉴权', () => {
  it('服务端下发令牌后，后续请求自动带上 Authorization 头', async () => {
    let issued = false
    const { api, calls } = makeApi(() =>
      issued
        ? ok({ guestId: 'g1', createdAt: '2026-12-21T00:00:00Z', account: null })
        : ok({ guestId: 'g1', createdAt: '2026-12-21T00:00:00Z', account: null, token: 'tok-abc' }),
    )
    await api.getSession()
    issued = true
    await api.getProfile()
    expect(calls[0].headers.authorization).toBeUndefined()
    expect(calls[1].headers.authorization).toBe('Bearer tok-abc')
  })

  it('服务端不下发令牌时，不发送 Authorization 头', async () => {
    const { api, calls } = makeApi(() =>
      ok({ guestId: 'g1', createdAt: '2026-12-21T00:00:00Z', account: null }),
    )
    await api.getSession()
    await api.getProfile()
    expect(calls[1].headers.authorization).toBeUndefined()
  })

  it('退出登录后本地令牌被清除', async () => {
    let issued = false
    const { api, calls } = makeApi(() =>
      issued
        ? new Response(null, { status: 204 })
        : ok({ guestId: 'g1', createdAt: '2026-12-21T00:00:00Z', account: null, token: 'tok-abc' }),
    )
    await api.getSession()
    issued = true
    await api.logout()
    issued = false
    await api.getProfile()
    expect(calls[2].headers.authorization).toBeUndefined()
  })

  it('令牌只写入注入的保管器，不落到 localStorage', async () => {
    const memory = new Map<string, string>()
    const fakeStorage = {
      getItem: (k: string) => memory.get(k) ?? null,
      setItem: (k: string, v: string) => void memory.set(k, v),
      removeItem: (k: string) => void memory.delete(k),
      clear: () => memory.clear(),
      key: () => null,
      length: 0,
    } as unknown as Storage
    const calls: Call[] = []
    const withStore = createHttpGameApi({
      baseUrl: 'https://api.example.com',
      fetchImpl: (async (input: RequestInfo | URL, init: RequestInit = {}) => {
        calls.push({
          url: String(input),
          method: init.method ?? 'GET',
          headers: (init.headers ?? {}) as Record<string, string>,
          body: undefined,
        })
        return ok({ guestId: 'g1', createdAt: '2026-12-21T00:00:00Z', account: null, token: 'tok-xyz' })
      }) as typeof fetch,
      tokenStore: createTokenStore(fakeStorage),
    })
    await withStore.getSession()
    expect([...memory.values()]).toContain('tok-xyz')
    expect(withStore.mode).toBe('http')
  })
})

