/**
 * http 模式实现：对接后端公开接口
 *   GET /api/game/history/events
 *   GET /api/game/history/events/:id
 * 错误结构对齐服务端统一错误体 { error: { code, message, details?, retryable? } }。
 */
import type { HistoricalEventDetail, HistoricalEventSummary } from '../types'
import { HistoryApiError } from './contract'
import type { HistoryApi } from './contract'

export interface HttpHistoryApiOptions {
  /** API 根地址；同源部署留空，跨源部署时填完整地址 */
  baseUrl?: string
  fetchImpl?: typeof fetch
}

interface RequestOptions {
  /** 详情 404 视为「不存在」返回 null，而不是抛错 */
  allowNotFound?: boolean
}

interface RawError {
  error?: {
    code?: string
    message?: string
    details?: unknown
    retryable?: boolean
  }
}

interface RawResponse {
  status: number
  data: unknown
}

const invalidResponse = (): never => {
  throw new HistoryApiError('INVALID_RESPONSE', '历史事件接口返回格式异常', 200)
}

export function createHttpHistoryApi(options: HttpHistoryApiOptions = {}): HistoryApi {
  const base = (options.baseUrl ?? '').replace(/\/+$/, '')
  const doFetch: typeof fetch = options.fetchImpl ?? ((...args) => fetch(...args))

  const request = async (path: string, opts: RequestOptions = {}): Promise<RawResponse> => {
    let res: Response
    try {
      res = await doFetch(`${base}${path}`, {
        method: 'GET',
        headers: { accept: 'application/json' },
      })
    } catch (reason) {
      throw new HistoryApiError('NETWORK_ERROR', '无法连接史册服务，请稍后重试', 0, reason, true)
    }

    // 详情 404 直接视为「不存在」，无需解析错误体
    if (opts.allowNotFound && res.status === 404) return { status: 404, data: null }

    const text = await res.text()
    let data: unknown = null
    try {
      data = text ? JSON.parse(text) : null
    } catch {
      data = null
    }

    if (!res.ok) {
      const err = (data as RawError | null)?.error
      throw new HistoryApiError(
        err?.code ?? `HTTP_${res.status}`,
        err?.message ?? `请求失败（${res.status}）`,
        res.status,
        err?.details,
        err?.retryable ?? res.status >= 500,
      )
    }

    return { status: res.status, data }
  }

  return {
    async listEvents(): Promise<HistoricalEventSummary[]> {
      const { data } = await request('/api/game/history/events')
      if (!Array.isArray(data)) invalidResponse()
      return data as HistoricalEventSummary[]
    },

    async getEvent(id: string): Promise<HistoricalEventDetail | null> {
      const { status, data } = await request(`/api/game/history/events/${encodeURIComponent(id)}`, {
        allowNotFound: true,
      })
      if (status === 404) return null
      if (data === null || typeof data !== 'object' || Array.isArray(data)) invalidResponse()
      return data as HistoricalEventDetail
    },
  }
}
