/**
 * 活动页的「现在」：挂载时取一次，并在本地时间跨过零点时自动刷新，
 * 页面重新可见时再取一次。这样 1 月 1 日活动可以在零点后自动出现，
 * 不会把昨天/前一天的节日状态一直留在已打开的页面上。
 */
import { useEffect, useState } from 'react'

const MIDNIGHT_BUFFER_MS = 50

/** 距离下一个本地自然日零点（多留 50ms 缓冲，避免定时器提前触发时仍落在前一天）的毫秒数 */
export function msUntilNextLocalMidnight(now: Date): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, MIDNIGHT_BUFFER_MS)
  return Math.max(1, next.getTime() - now.getTime())
}

export function useEventNow(): Date {
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    let timer: number | undefined
    const refresh = () => setNow(new Date())
    const schedule = () => {
      if (timer !== undefined) window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        refresh()
        schedule()
      }, msUntilNextLocalMidnight(new Date()))
    }

    schedule()
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        refresh()
        schedule()
      }
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      if (timer !== undefined) window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  return now
}
