/**
 * 历史大事件数据层的统一契约：页面只依赖 HistoryApi，
 * 由 local（仓库内档案）与 http（真实后端）两套实现提供一致行为。
 */
import type { HistoricalEventDetail, HistoricalEventSummary } from '../types'

export interface HistoryApi {
  /** 公开列表：仅已发布条目，按编年倒序 */
  listEvents(): Promise<HistoricalEventSummary[]>
  /** 公开详情：不存在或未发布返回 null */
  getEvent(id: string): Promise<HistoricalEventDetail | null>
}

/** 历史事件接口错误：结构对齐服务端统一错误体 { error: { code, message, details?, retryable? } } */
export class HistoryApiError extends Error {
  readonly code: string
  readonly status: number
  readonly details: unknown
  readonly retryable: boolean

  constructor(code: string, message: string, status: number, details?: unknown, retryable = false) {
    super(message)
    this.name = 'HistoryApiError'
    this.code = code
    this.status = status
    this.details = details
    this.retryable = retryable
  }
}
