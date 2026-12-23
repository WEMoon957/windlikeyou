/**
 * 历史大事件的数据加载：模块级缓存 + 并发复用 + React hooks。
 * 纯加载函数单独导出，便于测试与复用；hooks 只做状态编排。
 */
import { useCallback, useEffect, useState } from 'react'
import { historyApi } from './api'
import type { HistoryApi } from './api'
import type { HistoricalEventDetail, HistoricalEventSummary } from './types'

const DEFAULT_ERROR = '史册读取失败，请稍后重试'

function errorMessage(err: unknown): string {
  return (err instanceof Error && err.message) || DEFAULT_ERROR
}

let eventsCache: HistoricalEventSummary[] | null = null
let eventsInflight: Promise<HistoricalEventSummary[]> | null = null
const eventCache = new Map<string, HistoricalEventDetail>()

export function clearHistoryCache(): void {
  eventsCache = null
  eventsInflight = null
  eventCache.clear()
}

/** 加载公开事件列表：命中缓存直接返回；并发请求复用同一个 inflight；失败清掉 inflight 以便重试 */
export function loadHistoricalEvents(api: HistoryApi = historyApi): Promise<HistoricalEventSummary[]> {
  if (eventsCache) return Promise.resolve(eventsCache)
  if (eventsInflight) return eventsInflight

  let pending: Promise<HistoricalEventSummary[]>
  pending = api.listEvents().then(
    (events) => {
      eventsCache = events
      if (eventsInflight === pending) eventsInflight = null
      return events
    },
    (err: unknown) => {
      if (eventsInflight === pending) eventsInflight = null
      throw err
    },
  )
  eventsInflight = pending
  return pending
}

/** 加载单条事件详情：成功且非 null 才缓存（不存在不缓存，避免后续新增后一直命中空） */
export function loadHistoricalEvent(id: string, api: HistoryApi = historyApi): Promise<HistoricalEventDetail | null> {
  const cached = eventCache.get(id)
  if (cached) return Promise.resolve(cached)
  return api.getEvent(id).then((event) => {
    if (event) eventCache.set(id, event)
    return event
  })
}

export interface UseHistoricalEventsResult {
  events: HistoricalEventSummary[]
  loading: boolean
  error: string | null
  reload: () => void
}

export function useHistoricalEvents(api: HistoryApi = historyApi): UseHistoricalEventsResult {
  const [events, setEvents] = useState<HistoricalEventSummary[]>(() => eventsCache ?? [])
  const [loading, setLoading] = useState<boolean>(() => eventsCache === null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let alive = true

    if (eventsCache) {
      setEvents(eventsCache)
      setLoading(false)
      setError(null)
      return () => {
        alive = false
      }
    }

    setLoading(true)
    setError(null)
    loadHistoricalEvents(api).then(
      (list) => {
        if (!alive) return
        setEvents(list)
        setLoading(false)
      },
      (err: unknown) => {
        if (!alive) return
        setError(errorMessage(err))
        setLoading(false)
      },
    )

    return () => {
      alive = false
    }
  }, [api, attempt])

  const reload = useCallback(() => {
    eventsCache = null
    eventsInflight = null
    setLoading(true)
    setError(null)
    setAttempt((n) => n + 1)
  }, [])

  return { events, loading, error, reload }
}

interface EventState {
  /** 已完成的加载对应的 id；与当前 id 不一致说明数据尚未就绪（含初始状态） */
  id: string | null
  event: HistoricalEventDetail | null
  error: string | null
}

export interface UseHistoricalEventResult {
  event: HistoricalEventDetail | null
  loading: boolean
  error: string | null
  reload: () => void
}

export function useHistoricalEvent(id: string | undefined, api: HistoryApi = historyApi): UseHistoricalEventResult {
  const [state, setState] = useState<EventState>(() => {
    const cached = id ? eventCache.get(id) : undefined
    if (id && cached) return { id, event: cached, error: null }
    return { id: null, event: null, error: null }
  })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let alive = true

    if (!id) {
      setState({ id: null, event: null, error: null })
      return () => {
        alive = false
      }
    }

    const cached = eventCache.get(id)
    if (cached) {
      setState({ id, event: cached, error: null })
      return () => {
        alive = false
      }
    }

    loadHistoricalEvent(id, api).then(
      (event) => {
        if (!alive) return
        setState({ id, event, error: null })
      },
      (err: unknown) => {
        if (!alive) return
        setState({ id, event: null, error: errorMessage(err) })
      },
    )

    return () => {
      alive = false
    }
  }, [id, api, attempt])

  const reload = useCallback(() => {
    if (id) eventCache.delete(id)
    setAttempt((n) => n + 1)
  }, [id])

  // id 切换后，旧 id 的 event/error 一律不展示，渲染期即视为加载中，避免闪现上一条事件
  const current = id !== undefined && state.id === id
  const loading = Boolean(id) && !current

  return {
    event: current ? state.event : null,
    loading,
    error: current ? state.error : null,
    reload,
  }
}
