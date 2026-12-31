import { useLayoutEffect, useRef, useState } from 'react'
import { readProgress, readingPercent, saveProgress } from './readingProgress'
import type { ReadingPosition } from './readingProgress'
import { useNotice } from './useNotice'

function maxScroll() {
  return Math.max(0, document.documentElement.scrollHeight - window.innerHeight)
}

// 找到阅读线所在的段落。段后空白计入上一段，避免落在两段之间时跳行。
function capture(paragraphs: NodeListOf<HTMLElement>, line: number): ReadingPosition {
  const max = maxScroll()
  const ratio = max ? Math.max(0, Math.min(1, window.scrollY / max)) : 0
  if (!ratio || ratio === 1) return { ratio }

  let lo = 0
  let hi = paragraphs.length
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2)
    if (paragraphs[mid].getBoundingClientRect().top <= line) lo = mid + 1
    else hi = mid
  }
  if (!lo) return { ratio }
  const rect = paragraphs[lo - 1].getBoundingClientRect()
  const bottom = paragraphs[lo]?.getBoundingClientRect().top ?? rect.bottom
  if (bottom <= rect.top || line > bottom) return { ratio }
  return { ratio, paragraph: lo - 1, offset: (line - rect.top) / (bottom - rect.top) }
}

function restore(position: ReadingPosition, paragraphs: NodeListOf<HTMLElement>, line: number) {
  const { paragraph, offset, ratio } = position
  let top = ratio * maxScroll()
  if (paragraph !== undefined && offset !== undefined && paragraphs[paragraph]) {
    const rect = paragraphs[paragraph].getBoundingClientRect()
    const bottom = paragraphs[paragraph + 1]?.getBoundingClientRect().top ?? rect.bottom
    top = window.scrollY + rect.top + (bottom - rect.top) * offset - line
  }
  window.scrollTo({ top, behavior: 'instant' })
}

export function useReadingPosition(id: string, fontSize: number) {
  const panel = useRef<HTMLElement>(null)
  const toolbar = useRef<HTMLDivElement>(null)
  const [initial] = useState(() => readProgress(id) ?? { ratio: 0 })
  const position = useRef<ReadingPosition>(initial)
  const [progress, setProgress] = useState(initial.ratio)
  const [notice, notify] = useNotice()

  useLayoutEffect(() => {
    if (initial.ratio) notify(`已恢复上次阅读进度（${readingPercent(initial.ratio)}%）`)
  }, [initial, notify])

  useLayoutEffect(() => {
    const tools = toolbar.current!
    const paragraphs = panel.current!.querySelectorAll<HTMLElement>(':scope > p')
    const line = () => parseFloat(getComputedStyle(tools).top) + tools.offsetHeight + 8
    restore(position.current, paragraphs, line())
    let lastY = window.scrollY
    let timer: number | undefined
    const flush = () => {
      if (timer === undefined) return
      window.clearTimeout(timer)
      timer = undefined
      if (!saveProgress(id, position.current)) notify('无法保存阅读进度，请检查浏览器存储设置')
    }
    const onScroll = () => {
      // 恢复位置产生的滚动不应覆盖原记录，也不应改变最近阅读顺序。
      if (window.scrollY === lastY) return
      lastY = window.scrollY
      position.current = capture(paragraphs, line())
      setProgress(position.current.ratio)
      window.clearTimeout(timer)
      timer = window.setTimeout(flush, 400)
    }
    const onVisibility = () => {
      if (document.hidden) flush()
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', onVisibility)
      flush()
    }
  }, [id, fontSize, notify])

  return { panel, toolbar, progress, notice }
}
