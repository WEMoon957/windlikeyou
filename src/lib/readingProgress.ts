import { chapters } from '../data/chapters'
import { safeGetItem, safeSetItem } from './storage'

const PREFIX = 'qf-rk:reader-progress:'

export interface ReadingPosition {
  ratio: number
  // 正文段落序号与段内相对位置，适应不同屏宽和字号。
  paragraph?: number
  offset?: number
}

function isRatio(value: unknown): value is number {
  return typeof value === 'number' && value >= 0 && value <= 1
}

export function readProgress(id: string): (ReadingPosition & { updatedAt: number }) | null {
  try {
    const data = JSON.parse(safeGetItem(PREFIX + id) || 'null')
    if (!isRatio(data?.ratio)) return null
    const position: ReadingPosition = { ratio: data.ratio }
    if (Number.isSafeInteger(data.paragraph) && data.paragraph >= 0 && isRatio(data.offset)) {
      position.paragraph = data.paragraph
      position.offset = data.offset
    }
    // 旧记录只有 ratio 和 y，仍然按比例恢复。
    const updatedAt = Number.isSafeInteger(data.updatedAt) && data.updatedAt > 0 ? data.updatedAt : 0
    return { ...position, updatedAt }
  } catch {
    return null
  }
}

export function saveProgress(id: string, position: ReadingPosition) {
  return safeSetItem(PREFIX + id, JSON.stringify({ ...position, updatedAt: Date.now() }))
}

export function readingSuggestion() {
  const records = chapters.map((chapter) => readProgress(chapter.id))
  let latest = -1
  records.forEach((saved, index) => {
    if (!saved?.ratio) return
    // 旧记录没有时间戳，优先推荐读过的最靠后章节。
    if (saved.updatedAt >= (records[latest]?.updatedAt ?? 0)) latest = index
  })
  const saved = records[latest]
  if (!saved) return null
  if (saved.ratio === 1 && chapters[latest + 1] && records[latest + 1]?.ratio !== 1) {
    return { chapter: chapters[latest + 1], ratio: records[latest + 1]?.ratio ?? 0, next: true }
  }
  return { chapter: chapters[latest], ratio: saved.ratio, next: false }
}

export function readingPercent(ratio: number) {
  if (ratio === 0 || ratio === 1) return ratio * 100
  return Math.min(99, Math.max(1, Math.round(ratio * 100)))
}
