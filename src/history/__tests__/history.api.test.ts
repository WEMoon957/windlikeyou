/** 历史大事件数据层：local / http 两种实现、模式解析与模块级缓存 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { historicalEvents } from '../../data/historicalEvents'
import {
  HistoryApiError,
  createHttpHistoryApi,
  createLocalHistoryApi,
  historyApi,
  historyApiBase,
  historyApiMode,
  resolveHistoryApiMode,
} from '../api'
import type { HistoryApi } from '../api'
import { clearHistoryCache, loadHistoricalEvent, loadHistoricalEvents } from '../hooks'
import { formatEventDate, isValidEventDate } from '../date'
import type { HistoricalEvent, HistoricalEventDetail, HistoricalEventSummary } from '../types'

function makeEvent(overrides: Partial<HistoricalEvent> & Pick<HistoricalEvent, 'id'>): HistoricalEvent {
  return {
    title: `事件 ${overrides.id}`,
    eventDate: '2026-01-01',
    category: 'royal',
    importance: 'record',
    summary: `摘要 ${overrides.id}`,
    content: `正文 ${overrides.id}\n\n第二段`,
    historicalSignificance: `意义 ${overrides.id}`,
    relatedCharacters: [],
    relatedEventIds: [],
    status: 'published',
    eventStatus: 'occurred',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

describe('local API', () => {
  // 3 条已发布（乱序）+ 1 条草稿；new-pub 关联了一条已发布、一条草稿与一条不存在的事件
  const newPub = makeEvent({
    id: 'new-pub',
    title: '新事件',
    eventDate: '2026-12-23',
    category: 'royal',
    importance: 'national_major',
    relatedCharacters: [{ id: 'mi-linna', name: '芈琳娜' }],
    relatedEventIds: ['old-pub', 'draft-only', 'ghost', 'new-pub'],
    image: 'images/history/new-pub.webp',
    imageAlt: '新事件插画',
    imageCaption: '新事件题注',
  })
  const oldPub = makeEvent({ id: 'old-pub', title: '旧事件', eventDate: '2025-05-01', category: 'war_peace' })
  const midPub = makeEvent({ id: 'mid-pub', title: '中事件', eventDate: '2026-03-01', category: 'culture' })
  const draftOnly = makeEvent({
    id: 'draft-only',
    title: '草稿事件',
    eventDate: '2026-06-01',
    status: 'draft',
    relatedEventIds: ['old-pub'],
  })
  const source = () => [oldPub, draftOnly, newPub, midPub]

  it('listEvents 只返回已发布条目、按日期倒序且不含 content 字段', async () => {
    const api = createLocalHistoryApi({ source: source() })
    const list = await api.listEvents()
    expect(list.map((e) => e.id)).toEqual(['new-pub', 'mid-pub', 'old-pub'])
    for (const item of list) {
      expect('content' in item).toBe(false)
      expect(item.status).toBe('published')
      expect(item.title).toBeTruthy()
      expect(typeof item.summary).toBe('string')
    }
    // 插画：有图才带 image / imageAlt，题注只出现在详情里
    expect(list[0].image).toBe('images/history/new-pub.webp')
    expect(list[0].imageAlt).toBe('新事件插画')
    expect('imageCaption' in list[0]).toBe(false)
    expect('image' in list[1]).toBe(false)
    expect('imageAlt' in list[1]).toBe(false)
    expect(await createLocalHistoryApi({ source: [] }).listEvents()).toEqual([])
  })

  it('默认数据源为仓库内 historicalEvents，首条为 milinna-palace-move', async () => {
    const api = createLocalHistoryApi()
    const list = await api.listEvents()
    expect(list.map((e) => e.id)).toEqual(historicalEvents.filter((e) => e.status === 'published').map((e) => e.id))
    expect(list[0].id).toBe('milinna-palace-move')
    expect(list[0].title).toBe('芈琳娜乔迁新皇宫')
  })

  it('getEvent 返回完整字段，relatedEvents 只解析已发布且存在的事件', async () => {
    const api = createLocalHistoryApi({ source: source() })
    const detail = await api.getEvent('new-pub')
    expect(detail).not.toBeNull()
    expect(detail?.id).toBe('new-pub')
    expect(detail?.content).toBe('正文 new-pub\n\n第二段')
    expect(detail?.historicalSignificance).toBe('意义 new-pub')
    expect(detail?.createdAt).toBe('2026-01-01T00:00:00.000Z')
    expect(detail?.relatedCharacters).toEqual([{ id: 'mi-linna', name: '芈琳娜' }])
    expect(detail?.image).toBe('images/history/new-pub.webp')
    expect(detail?.imageAlt).toBe('新事件插画')
    expect(detail?.imageCaption).toBe('新事件题注')
    // 关联 id 与 relatedEvents 一致：草稿 draft-only、不存在 ghost、自身 new-pub 均被过滤
    expect(detail?.relatedEventIds).toEqual(['old-pub'])
    expect(detail?.relatedEvents).toEqual([
      { id: 'old-pub', title: '旧事件', eventDate: '2025-05-01', category: 'war_peace', importance: 'record' },
    ])
  })

  it('草稿与不存在的事件返回 null', async () => {
    const api = createLocalHistoryApi({ source: source() })
    expect(await api.getEvent('draft-only')).toBeNull()
    expect(await api.getEvent('missing')).toBeNull()
    expect(await api.getEvent('')).toBeNull()
  })

  it('修改返回对象不影响数据源', async () => {
    const pool = source()
    const api = createLocalHistoryApi({ source: pool })
    const snapshot = JSON.stringify(pool)

    const detail = (await api.getEvent('new-pub')) as HistoricalEventDetail
    detail.title = '被篡改'
    detail.relatedCharacters[0].name = '被改名'
    detail.relatedCharacters.push({ id: 'ghost', name: '幽灵' })
    detail.relatedEventIds.push('injected')
    detail.relatedEvents[0].title = '被篡改的相关事件'
    detail.relatedEvents.push({ id: 'x', title: 'x', eventDate: '2026-01-01', category: 'royal', importance: 'record' })

    const list = await api.listEvents()
    const summary = list[0] as HistoricalEventSummary
    summary.title = '摘要被篡改'
    summary.relatedCharacters.push({ id: 'ghost', name: '幽灵' })

    expect(JSON.stringify(pool)).toBe(snapshot)
    const again = await api.getEvent('new-pub')
    expect(again?.title).toBe('新事件')
    expect(again?.relatedCharacters).toEqual([{ id: 'mi-linna', name: '芈琳娜' }])
    expect(again?.relatedEventIds).toEqual(['old-pub'])
    expect(again?.relatedEvents.map((e) => e.title)).toEqual(['旧事件'])
    const listAgain = await api.listEvents()
    expect(listAgain[0].title).toBe('新事件')
    expect(listAgain[0].relatedCharacters).toEqual([{ id: 'mi-linna', name: '芈琳娜' }])
  })
})

function fakeResponse(status: number, body?: unknown): Response {
  const text = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body)
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => text,
  } as Response
}

async function catchError(task: Promise<unknown>): Promise<HistoryApiError> {
  try {
    await task
  } catch (err) {
    expect(err).toBeInstanceOf(HistoryApiError)
    return err as HistoryApiError
  }
  throw new Error('预期抛出 HistoryApiError，但请求成功返回')
}

describe('http API', () => {
  const listPayload = [
    {
      id: 'milinna-palace-move',
      title: '芈琳娜乔迁新皇宫',
      eventDate: '2026-12-23',
      category: 'royal',
      importance: 'national_major',
      summary: '摘要',
      relatedCharacters: [{ id: 'mi-linna', name: '芈琳娜' }],
      status: 'published',
      eventStatus: 'occurred',
      updatedAt: '2026-12-23T00:00:00.000Z',
    },
  ]
  const detailPayload = {
    ...listPayload[0],
    content: '正文',
    historicalSignificance: '意义',
    relatedEventIds: [],
    createdAt: '2026-12-23T00:00:00.000Z',
    relatedEvents: [],
  }

  it('列表：GET 正确 URL、去掉 baseUrl 末尾斜杠并带 accept 头', async () => {
    const fetchImpl = vi.fn(async () => fakeResponse(200, listPayload))
    const api = createHttpHistoryApi({ baseUrl: 'https://api.example.com///', fetchImpl: fetchImpl as unknown as typeof fetch })
    const list = await api.listEvents()
    expect(list).toEqual(listPayload)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://api.example.com/api/game/history/events')
    expect(init.method).toBe('GET')
    expect(init.headers).toEqual({ accept: 'application/json' })
  })

  it('baseUrl 为空时走同源路径', async () => {
    const fetchImpl = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => fakeResponse(200, []))
    await createHttpHistoryApi({ fetchImpl: fetchImpl as unknown as typeof fetch }).listEvents()
    expect(fetchImpl.mock.calls[0][0]).toBe('/api/game/history/events')
  })

  it('详情：id 做 encodeURIComponent，200 返回解析后的对象', async () => {
    const fetchImpl = vi.fn(async () => fakeResponse(200, detailPayload))
    const api = createHttpHistoryApi({ baseUrl: 'https://api.example.com/', fetchImpl: fetchImpl as unknown as typeof fetch })
    const detail = await api.getEvent('a/b c?x=1')
    expect(detail).toEqual(detailPayload)
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://api.example.com/api/game/history/events/a%2Fb%20c%3Fx%3D1')
    expect(init.method).toBe('GET')
    expect(init.headers).toEqual({ accept: 'application/json' })
  })

  it('详情 404 返回 null 而不抛错', async () => {
    const fetchImpl = vi.fn(async () =>
      fakeResponse(404, { error: { code: 'NOT_FOUND', message: '事件不存在' } }),
    )
    const api = createHttpHistoryApi({ fetchImpl: fetchImpl as unknown as typeof fetch })
    expect(await api.getEvent('missing')).toBeNull()
    // 列表 404 仍视为错误
    const listFetch = vi.fn(async () => fakeResponse(404, { error: { code: 'NOT_FOUND', message: '无此接口' } }))
    const err = await catchError(createHttpHistoryApi({ fetchImpl: listFetch as unknown as typeof fetch }).listEvents())
    expect(err.code).toBe('NOT_FOUND')
    expect(err.status).toBe(404)
  })

  it('500 + 统一错误体：抛 HistoryApiError 且字段正确', async () => {
    const fetchImpl = vi.fn(async () =>
      fakeResponse(500, {
        error: { code: 'DB_DOWN', message: '数据库暂不可用', details: { retryAfter: 5 }, retryable: true },
      }),
    )
    const api = createHttpHistoryApi({ fetchImpl: fetchImpl as unknown as typeof fetch })
    const err = await catchError(api.listEvents())
    expect(err).toBeInstanceOf(Error)
    expect(err.name).toBe('HistoryApiError')
    expect(err.code).toBe('DB_DOWN')
    expect(err.message).toBe('数据库暂不可用')
    expect(err.status).toBe(500)
    expect(err.details).toEqual({ retryAfter: 5 })
    expect(err.retryable).toBe(true)
  })

  it('无 error 体的 502 回退 HTTP_502 且默认可重试；4xx 默认不可重试', async () => {
    const plain502 = vi.fn(async () => fakeResponse(502, '<html>Bad Gateway</html>'))
    const err502 = await catchError(createHttpHistoryApi({ fetchImpl: plain502 as unknown as typeof fetch }).listEvents())
    expect(err502.code).toBe('HTTP_502')
    expect(err502.message).toBe('请求失败（502）')
    expect(err502.status).toBe(502)
    expect(err502.details).toBeUndefined()
    expect(err502.retryable).toBe(true)

    const empty502 = vi.fn(async () => fakeResponse(502))
    const errEmpty = await catchError(createHttpHistoryApi({ fetchImpl: empty502 as unknown as typeof fetch }).listEvents())
    expect(errEmpty.code).toBe('HTTP_502')
    expect(errEmpty.retryable).toBe(true)

    const plain400 = vi.fn(async () => fakeResponse(400))
    const err400 = await catchError(createHttpHistoryApi({ fetchImpl: plain400 as unknown as typeof fetch }).listEvents())
    expect(err400.code).toBe('HTTP_400')
    expect(err400.message).toBe('请求失败（400）')
    expect(err400.status).toBe(400)
    expect(err400.retryable).toBe(false)

    // 错误体显式给出的 retryable 优先于状态码默认值
    const explicit = vi.fn(async () =>
      fakeResponse(503, { error: { code: 'MAINTENANCE', message: '维护中', retryable: false } }),
    )
    const errExplicit = await catchError(
      createHttpHistoryApi({ fetchImpl: explicit as unknown as typeof fetch }).listEvents(),
    )
    expect(errExplicit.code).toBe('MAINTENANCE')
    expect(errExplicit.retryable).toBe(false)
  })

  it('网络异常（fetch reject）转 NETWORK_ERROR，status=0 且可重试', async () => {
    const reason = new TypeError('Failed to fetch')
    const fetchImpl = vi.fn(async () => {
      throw reason
    })
    const api = createHttpHistoryApi({ fetchImpl: fetchImpl as unknown as typeof fetch })
    const err = await catchError(api.listEvents())
    expect(err.code).toBe('NETWORK_ERROR')
    expect(err.message).toBe('无法连接史册服务，请稍后重试')
    expect(err.status).toBe(0)
    expect(err.details).toBe(reason)
    expect(err.retryable).toBe(true)

    const detailErr = await catchError(api.getEvent('x'))
    expect(detailErr.code).toBe('NETWORK_ERROR')
  })

  it('列表非数组 / 详情非对象 / 非 JSON 响应一律 INVALID_RESPONSE', async () => {
    const cases: Array<{ status: number; body: unknown }> = [
      { status: 200, body: { events: [] } },
      { status: 200, body: null },
      { status: 200, body: 'not-json' },
    ]
    for (const c of cases) {
      const fetchImpl = vi.fn(async () => fakeResponse(c.status, c.body))
      const err = await catchError(
        createHttpHistoryApi({ fetchImpl: fetchImpl as unknown as typeof fetch }).listEvents(),
      )
      expect(err.code).toBe('INVALID_RESPONSE')
      expect(err.message).toBe('历史事件接口返回格式异常')
      expect(err.status).toBe(200)
    }

    const detailCases: Array<{ status: number; body: unknown }> = [
      { status: 200, body: ['not', 'object'] },
      { status: 200, body: 'plain text' },
      { status: 200, body: null },
      { status: 200, body: 'not-json' },
      { status: 200, body: 42 },
    ]
    for (const c of detailCases) {
      const fetchImpl = vi.fn(async () => fakeResponse(c.status, c.body))
      const err = await catchError(
        createHttpHistoryApi({ fetchImpl: fetchImpl as unknown as typeof fetch }).getEvent('x'),
      )
      expect(err.code).toBe('INVALID_RESPONSE')
      expect(err.status).toBe(200)
    }

    // 合法的 JSON 字符串数组也不被当作详情对象
    const arrFetch = vi.fn(async () => fakeResponse(200, '[]'))
    const arrErr = await catchError(
      createHttpHistoryApi({ fetchImpl: arrFetch as unknown as typeof fetch }).getEvent('x'),
    )
    expect(arrErr.code).toBe('INVALID_RESPONSE')
  })
})

describe('resolveHistoryApiMode 与入口导出', () => {
  it('默认 local', () => {
    expect(resolveHistoryApiMode({})).toBe('local')
    expect(resolveHistoryApiMode({ VITE_HISTORY_API_MODE: '', VITE_GAME_API_MODE: '' })).toBe('local')
  })

  it('VITE_HISTORY_API_MODE=http 切到 http', () => {
    expect(resolveHistoryApiMode({ VITE_HISTORY_API_MODE: 'http' })).toBe('http')
  })

  it('未设 HISTORY 时回退 VITE_GAME_API_MODE', () => {
    expect(resolveHistoryApiMode({ VITE_GAME_API_MODE: 'http' })).toBe('http')
    expect(resolveHistoryApiMode({ VITE_HISTORY_API_MODE: '', VITE_GAME_API_MODE: 'http' })).toBe('http')
    expect(resolveHistoryApiMode({ VITE_HISTORY_API_MODE: '   ', VITE_GAME_API_MODE: 'http' })).toBe('http')
  })

  it('HISTORY=local 覆盖 GAME=http', () => {
    expect(resolveHistoryApiMode({ VITE_HISTORY_API_MODE: 'local', VITE_GAME_API_MODE: 'http' })).toBe('local')
  })

  it('忽略大小写与首尾空格', () => {
    expect(resolveHistoryApiMode({ VITE_HISTORY_API_MODE: ' HTTP ' })).toBe('http')
    expect(resolveHistoryApiMode({ VITE_HISTORY_API_MODE: 'Http' })).toBe('http')
    expect(resolveHistoryApiMode({ VITE_GAME_API_MODE: '  HtTp  ' })).toBe('http')
    expect(resolveHistoryApiMode({ VITE_HISTORY_API_MODE: ' Local ', VITE_GAME_API_MODE: 'http' })).toBe('local')
  })

  it('非法值回退 local', () => {
    expect(resolveHistoryApiMode({ VITE_HISTORY_API_MODE: 'server', VITE_GAME_API_MODE: 'http' })).toBe('local')
    expect(resolveHistoryApiMode({ VITE_HISTORY_API_MODE: 'true' })).toBe('local')
    expect(resolveHistoryApiMode({ VITE_GAME_API_MODE: 'remote' })).toBe('local')
    expect(resolveHistoryApiMode({ VITE_GAME_API_MODE: 'https' })).toBe('local')
  })

  it('入口导出：mode、base 与单例 historyApi 可用', async () => {
    expect(['local', 'http']).toContain(historyApiMode)
    expect(typeof historyApiBase).toBe('string')
    expect(typeof historyApi.listEvents).toBe('function')
    expect(typeof historyApi.getEvent).toBe('function')
    expect(typeof HistoryApiError).toBe('function')
    expect(typeof createLocalHistoryApi).toBe('function')
    expect(typeof createHttpHistoryApi).toBe('function')
    if (historyApiMode === 'local') {
      const list = await historyApi.listEvents()
      expect(list[0].id).toBe('milinna-palace-move')
      expect(isValidEventDate(list[0].eventDate)).toBe(true)
      expect(formatEventDate(list[0].eventDate)).toBe('2026年12月23日')
    }
  })
})

describe('模块级缓存与纯加载函数', () => {
  const summary = (id: string): HistoricalEventSummary => ({
    id,
    title: `事件 ${id}`,
    eventDate: '2026-12-23',
    category: 'royal',
    importance: 'national_major',
    summary: '摘要',
    relatedCharacters: [],
    status: 'published',
    eventStatus: 'occurred',
    updatedAt: '2026-12-23T00:00:00.000Z',
  })
  const detail = (id: string): HistoricalEventDetail => ({
    ...makeEvent({ id }),
    relatedEvents: [],
  })

  function deferred<T>() {
    let resolve!: (value: T) => void
    let reject!: (reason?: unknown) => void
    const promise = new Promise<T>((res, rej) => {
      resolve = res
      reject = rej
    })
    return { promise, resolve, reject }
  }

  beforeEach(() => {
    clearHistoryCache()
  })

  it('loadHistoricalEvents：并发复用同一个 inflight，成功后命中缓存', async () => {
    const gate = deferred<HistoricalEventSummary[]>()
    const listEvents = vi.fn(() => gate.promise)
    const api: HistoryApi = { listEvents, getEvent: vi.fn(async () => null) }

    const p1 = loadHistoricalEvents(api)
    const p2 = loadHistoricalEvents(api)
    expect(listEvents).toHaveBeenCalledTimes(1)
    expect(p1).toBe(p2)

    const payload = [summary('a')]
    gate.resolve(payload)
    await expect(p1).resolves.toEqual(payload)
    await expect(p2).resolves.toEqual(payload)

    // 缓存命中后不再请求
    await expect(loadHistoricalEvents(api)).resolves.toEqual(payload)
    expect(listEvents).toHaveBeenCalledTimes(1)

    // 清缓存后重新请求
    clearHistoryCache()
    const listEvents2 = vi.fn(async () => [summary('b')])
    const api2: HistoryApi = { listEvents: listEvents2, getEvent: vi.fn(async () => null) }
    await expect(loadHistoricalEvents(api2)).resolves.toEqual([summary('b')])
    expect(listEvents2).toHaveBeenCalledTimes(1)
  })

  it('loadHistoricalEvents：失败清掉 inflight 以便重试', async () => {
    const listEvents = vi
      .fn<() => Promise<HistoricalEventSummary[]>>()
      .mockRejectedValueOnce(new Error('网络异常'))
      .mockResolvedValueOnce([summary('ok')])
    const api: HistoryApi = { listEvents, getEvent: vi.fn(async () => null) }

    await expect(loadHistoricalEvents(api)).rejects.toThrow('网络异常')
    await expect(loadHistoricalEvents(api)).resolves.toEqual([summary('ok')])
    expect(listEvents).toHaveBeenCalledTimes(2)
    // 第二次成功后已缓存
    await loadHistoricalEvents(api)
    expect(listEvents).toHaveBeenCalledTimes(2)
  })

  it('loadHistoricalEvent：成功且非 null 才缓存；null 不缓存；clearHistoryCache 清空', async () => {
    const getEvent = vi.fn(async (id: string) => (id === 'missing' ? null : detail(id)))
    const api: HistoryApi = { listEvents: vi.fn(async () => []), getEvent }

    const first = await loadHistoricalEvent('here', api)
    expect(first?.id).toBe('here')
    // 命中缓存：同一个对象，不再请求
    const second = await loadHistoricalEvent('here', api)
    expect(second).toBe(first)
    expect(getEvent).toHaveBeenCalledTimes(1)

    // 不存在的结果不进缓存，下次仍会请求
    await expect(loadHistoricalEvent('missing', api)).resolves.toBeNull()
    await expect(loadHistoricalEvent('missing', api)).resolves.toBeNull()
    expect(getEvent).toHaveBeenCalledTimes(3)

    // 失败不缓存，且错误向上传递
    getEvent.mockRejectedValueOnce(new Error('读取失败'))
    await expect(loadHistoricalEvent('here2', api)).rejects.toThrow('读取失败')
    await expect(loadHistoricalEvent('here2', api)).resolves.toMatchObject({ id: 'here2' })

    clearHistoryCache()
    await loadHistoricalEvent('here', api)
    expect(getEvent.mock.calls.filter(([id]) => id === 'here')).toHaveLength(2)
  })

  it('loadHistoricalEvent：详情缓存与列表缓存互相独立', async () => {
    const api: HistoryApi = {
      listEvents: vi.fn(async () => [summary('a')]),
      getEvent: vi.fn(async (id: string) => detail(id)),
    }
    await loadHistoricalEvent('a', api)
    await loadHistoricalEvents(api)
    clearHistoryCache()
    await loadHistoricalEvent('a', api)
    expect(api.getEvent).toHaveBeenCalledTimes(2)
    await loadHistoricalEvents(api)
    expect(api.listEvents).toHaveBeenCalledTimes(2)
  })
})
