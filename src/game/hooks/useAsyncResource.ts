import { useCallback, useEffect, useRef, useState } from 'react'
import type { DependencyList } from 'react'

export interface AsyncResource<T> {
  data: T | null
  loading: boolean
  error: string | null
  /** 重新拉取；内部捕获异常并落到 error 状态，调用方无需再 catch，也不会产生未处理拒绝 */
  reload: () => Promise<void>
}

export interface AsyncResourceOptions {
  /** loader 抛出的不是 Error（或 message 为空）时的兜底文案 */
  fallbackError?: string
}

export function asyncErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim()) return error.message.trim()
  if (typeof error === 'string' && error.trim()) return error.trim()
  return fallback
}

/**
 * 游戏页面统一的异步资源状态：loading / error / data + 可重复调用的 reload。
 *
 * - 每次请求带递增序号：重试、依赖变化或组件卸载后，过期的响应与异常都会被丢弃；
 * - reload 不向外抛错，所有 Promise 拒绝都在 hook 内转成 error，界面只负责展示与重试。
 */
export function useAsyncResource<T>(
  loader: () => Promise<T>,
  deps: DependencyList,
  options: AsyncResourceOptions = {},
): AsyncResource<T> {
  const loaderRef = useRef(loader)
  loaderRef.current = loader
  const fallbackRef = useRef(options.fallbackError ?? '载入失败，请稍后重试')
  fallbackRef.current = options.fallbackError ?? '载入失败，请稍后重试'

  const seq = useRef(0)
  const mounted = useRef(true)
  const [state, setState] = useState<{ data: T | null; loading: boolean; error: string | null }>({
    data: null,
    loading: true,
    error: null,
  })

  const reload = useCallback(async (): Promise<void> => {
    if (!mounted.current) return
    const id = ++seq.current
    setState((prev) => ({ data: prev.data, loading: true, error: null }))
    try {
      const data = await loaderRef.current()
      if (!mounted.current || id !== seq.current) return
      setState({ data, loading: false, error: null })
    } catch (error) {
      if (!mounted.current || id !== seq.current) return
      setState({ data: null, loading: false, error: asyncErrorMessage(error, fallbackRef.current) })
    }
  }, [])

  useEffect(() => {
    mounted.current = true
    void reload()
    return () => {
      mounted.current = false
      seq.current += 1
    }
    // deps 由调用方声明；loader 通过 ref 读取最新闭包，不进入依赖数组
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reload, ...deps])

  return { ...state, reload }
}
