/**
 * 活动页的「现在」：挂载时取一次，页面重新可见时再取一次。
 *
 * 页面打开后跨过零点（或切到别的标签页再回来）时，日期会跟着更新，
 * 不会把昨天的活动当成今天还在举行。刷新页面同样会重新取。
 */
import { useEffect, useState } from 'react'

export function useEventNow(): Date {
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const refresh = () => setNow(new Date())
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])

  return now
}
