import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Attribution, StoredAttribution } from '../attribution'

/** 轻量 sessionStorage 替身：node 测试环境没有 DOM */
const makeStorage = () => {
  const map = new Map<string, string>()
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value)
    },
    removeItem: (key: string) => {
      map.delete(key)
    },
    clear: () => map.clear(),
    key: () => null,
    get length() {
      return map.size
    },
    map,
  }
}

const stubWindow = (opts: {
  href?: string
  search?: string
  hash?: string
  pathname?: string
  storage?: ReturnType<typeof makeStorage> | null
}) => {
  const location = {
    href: opts.href ?? 'https://example.com/',
    search: opts.search ?? '',
    hash: opts.hash ?? '',
    pathname: opts.pathname ?? '/',
  }
  const win = {
    location,
    sessionStorage: opts.storage ?? undefined,
  }
  vi.stubGlobal('window', win)
  return win
}

/** 每次重新加载模块，清掉页面内缓存，模拟新开页面 */
const load = async () => {
  vi.resetModules()
  return import('../attribution')
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('sanitizeValue', () => {
  it('去首尾空白并裁剪到 100 字符', async () => {
    const { sanitizeValue } = await load()
    expect(sanitizeValue('  wechat  ')).toBe('wechat')
    expect(sanitizeValue('a'.repeat(150))).toBe('a'.repeat(100))
    expect(sanitizeValue('   ')).toBeNull()
    expect(sanitizeValue('')).toBeNull()
  })

  it('丢弃形似邮箱或手机号的值', async () => {
    const { sanitizeValue } = await load()
    expect(sanitizeValue('player@example.com')).toBeNull()
    expect(sanitizeValue('  foo.bar@qq.com ')).toBeNull()
    expect(sanitizeValue('13812345678')).toBeNull()
    expect(sanitizeValue('+86 138-1234-5678')).toBeNull()
    expect(sanitizeValue('+8613812345678')).toBeNull()
    // 普通活动编号、日期类字符串不应被误伤
    expect(sanitizeValue('spring_sale_2026')).toBe('spring_sale_2026')
    expect(sanitizeValue('20260101')).toBe('20260101')
  })
})

describe('parseAttribution', () => {
  it('只解析 utm_source / utm_medium / utm_campaign，忽略其他参数', async () => {
    const { parseAttribution } = await load()
    const result = parseAttribution(
      '?utm_source=wechat&utm_medium=social&utm_campaign=spring_2026&utm_content=ignored&fbclid=abc&email=a@b.com',
    )
    expect(result).toEqual({ source: 'wechat', medium: 'social', campaign: 'spring_2026' })
    expect(Object.keys(result).sort()).toEqual(['campaign', 'medium', 'source'])
  })

  it('没有 utm 时回落到 (direct) / (none)', async () => {
    const { parseAttribution } = await load()
    expect(parseAttribution('')).toEqual({ source: '(direct)', medium: '(none)', campaign: '(none)' })
    expect(parseAttribution('?foo=bar')).toEqual({ source: '(direct)', medium: '(none)', campaign: '(none)' })
  })

  it('utm 值形似邮箱或手机号时视为无效并回落', async () => {
    const { parseAttribution } = await load()
    expect(parseAttribution('?utm_source=13812345678&utm_medium=a@b.com&utm_campaign=c1')).toEqual({
      source: '(direct)',
      medium: '(none)',
      campaign: 'c1',
    })
  })
})

describe('captureAttribution / attributionProps', () => {
  it('从普通查询串捕获首次触点并写入 sessionStorage', async () => {
    const storage = makeStorage()
    stubWindow({
      href: 'https://example.com/?utm_source=bilibili&utm_medium=video&utm_campaign=opening',
      search: '?utm_source=bilibili&utm_medium=video&utm_campaign=opening',
      pathname: '/',
      storage,
    })
    const { captureAttribution, ATTRIBUTION_STORAGE_KEY } = await load()

    const first = captureAttribution()
    expect(first).toEqual({ source: 'bilibili', medium: 'video', campaign: 'opening' })

    const stored = JSON.parse(storage.map.get(ATTRIBUTION_STORAGE_KEY) ?? '{}') as StoredAttribution
    expect(stored.source).toBe('bilibili')
    expect(stored.medium).toBe('video')
    expect(stored.campaign).toBe('opening')
    expect(stored.landingPath).toBe('/')
    expect(typeof stored.ts).toBe('string')
    expect(Number.isNaN(Date.parse(stored.ts))).toBe(false)
  })

  it('HashRouter 的 hash 查询串同样能解析，landingPath 取 hash 路由', async () => {
    const storage = makeStorage()
    stubWindow({
      href: 'https://example.com/#/game/story?utm_source=wechat&utm_campaign=share_card',
      hash: '#/game/story?utm_source=wechat&utm_campaign=share_card',
      pathname: '/',
      storage,
    })
    const { captureAttribution, ATTRIBUTION_STORAGE_KEY } = await load()

    expect(captureAttribution()).toEqual({ source: 'wechat', medium: '(none)', campaign: 'share_card' })
    const stored = JSON.parse(storage.map.get(ATTRIBUTION_STORAGE_KEY) ?? '{}') as StoredAttribution
    expect(stored.landingPath).toBe('/game/story')
  })

  it('同一会话内首次触点不被后续页面覆盖（含内存与 sessionStorage）', async () => {
    const storage = makeStorage()
    const win = stubWindow({
      search: '?utm_source=first&utm_medium=social',
      hash: '#/game',
      storage,
    })
    const { captureAttribution, ATTRIBUTION_STORAGE_KEY } = await load()

    expect(captureAttribution().source).toBe('first')

    // 模拟站内切页并带上了新的 utm 参数：第一次记录保持不变
    win.location.search = '?utm_source=second&utm_medium=email'
    win.location.hash = '#/game/endings?utm_source=third'
    expect(captureAttribution()).toEqual({ source: 'first', medium: 'social', campaign: '(none)' })
    const stored = JSON.parse(storage.map.get(ATTRIBUTION_STORAGE_KEY) ?? '{}') as StoredAttribution
    expect(stored.source).toBe('first')
  })

  it('已有会话记录时直接沿用，不覆盖首次触点', async () => {
    const storage = makeStorage()
    const existing: StoredAttribution = {
      source: 'old_source',
      medium: 'old_medium',
      campaign: 'old_campaign',
      landingPath: '/game/story',
      ts: '2026-01-01T00:00:00.000Z',
    }
    storage.map.set('qf-attribution:first-touch', JSON.stringify(existing))
    stubWindow({ search: '?utm_source=new_source', storage })
    const { captureAttribution } = await load()

    expect(captureAttribution()).toEqual({
      source: 'old_source',
      medium: 'old_medium',
      campaign: 'old_campaign',
    })
    expect(JSON.parse(storage.map.get('qf-attribution:first-touch') ?? '{}')).toEqual(existing)
  })

  it('sessionStorage 不可用（隐私模式）时静默降级为当次页面内有效', async () => {
    const broken = {
      getItem: () => {
        throw new Error('storage disabled')
      },
      setItem: () => {
        throw new Error('storage disabled')
      },
    }
    const win = stubWindow({
      search: '?utm_source=private_mode',
      storage: broken as unknown as ReturnType<typeof makeStorage>,
    })
    const { captureAttribution } = await load()

    let result: Attribution | undefined
    expect(() => {
      result = captureAttribution()
    }).not.toThrow()
    expect(result).toEqual({ source: 'private_mode', medium: '(none)', campaign: '(none)' })

    // 同一页面内后续调用仍然稳定，不因存储失败而报错或变化
    win.location.search = '?utm_source=other'
    expect(captureAttribution()).toEqual({ source: 'private_mode', medium: '(none)', campaign: '(none)' })
  })

  it('没有 window 环境时也能运行并返回默认值', async () => {
    const { captureAttribution } = await load()
    expect(captureAttribution()).toEqual({ source: '(direct)', medium: '(none)', campaign: '(none)' })
  })

  it('attributionProps 只返回三个 utm 字符串键', async () => {
    stubWindow({
      search: '?utm_source=wechat&utm_medium=social&utm_campaign=launch',
      hash: '#/game/story',
      storage: makeStorage(),
    })
    const { attributionProps } = await load()

    const props = attributionProps()
    expect(props).toEqual({
      utm_source: 'wechat',
      utm_medium: 'social',
      utm_campaign: 'launch',
    })
    expect(Object.keys(props).sort()).toEqual(['utm_campaign', 'utm_medium', 'utm_source'])
    expect(Object.values(props).every((v) => typeof v === 'string')).toBe(true)
    // 不得包含任何黑名单键名
    for (const key of Object.keys(props)) {
      expect(/^(e?mail|phone|tel|mobile|token|password|secret|user_?id|guest_?id|account_?id|session_?id|ip)$/i.test(key)).toBe(false)
    }
  })
})
