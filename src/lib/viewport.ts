import { useEffect, useState } from 'react'

/** 与 global.css 的移动端断点保持一致（max-width: 760px） */
export const COMPACT_BREAKPOINT = 760

export function isCompactWidth(width: number): boolean {
  return Number.isFinite(width) && width <= COMPACT_BREAKPOINT
}

/** 用户是否更偏好减少动态效果（尊重系统设置；平滑滚动也应随之关闭） */
export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** 枫灯数量：PC 端七盏，移动端五盏（少两盏，动画更轻） */
export function lanternCount(compact: boolean): number {
  return compact ? 5 : 7
}

/** 视口是否移动端；首帧按桌面渲染，挂载后同步，避免 SSR / 首屏闪烁 */
export function useIsCompactViewport(): boolean {
  const [compact, setCompact] = useState(false)

  useEffect(() => {
    const mq = window.matchMedia(`(max-width: ${COMPACT_BREAKPOINT}px)`)
    const sync = () => setCompact(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])

  return compact
}
