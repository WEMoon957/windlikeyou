import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'

export default function ScrollToTop() {
  const { pathname } = useLocation()

  useEffect(() => {
    // 阅读器在布局阶段自行定位，不能再被全局滚动覆盖。
    if (!/^\/story(?:\/|$)/.test(pathname)) window.scrollTo({ top: 0, behavior: 'instant' })
  }, [pathname])

  return null
}
