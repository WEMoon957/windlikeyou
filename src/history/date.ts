/**
 * 历史事件的日期工具：只按 YYYY-MM-DD 的日期分量解析与格式化，
 * 不把事件日期交给 new Date('YYYY-MM-DD') 做时区换算，避免跨时区错位一天。
 * 「今天」则取设备本地日历日（与用户看到的日期一致）。
 */
import { toLocalDateKey } from '../lib/festival'

export { toLocalDateKey }

export interface EventDateParts {
  year: number
  month: number
  day: number
}

const DATE_KEY = /^(\d{4})-(\d{2})-(\d{2})$/

/** 解析 YYYY-MM-DD；格式非法或不是真实存在的公历日期时返回 null */
export function parseEventDate(value: string): EventDateParts | null {
  const match = DATE_KEY.exec(value)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > 31) return null
  // 用 UTC 分量回验闰年与大小月，纯校验，不涉时区展示
  const probe = new Date(Date.UTC(year, month - 1, day))
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) {
    return null
  }
  return { year, month, day }
}

export function isValidEventDate(value: string): boolean {
  return parseEventDate(value) !== null
}

/** 2026-12-23 → 2026年12月23日；非法输入原样返回 */
export function formatEventDate(value: string): string {
  const parts = parseEventDate(value)
  if (!parts) return value
  return `${parts.year}年${parts.month}月${parts.day}日`
}

/** 2026-12-23 → 12 月 23 日（时间轴日期块用，年份单独展示） */
export function formatEventMonthDay(value: string): string {
  const parts = parseEventDate(value)
  if (!parts) return value
  return `${parts.month} 月 ${parts.day} 日`
}

export function eventYearOf(value: string): number | null {
  return parseEventDate(value)?.year ?? null
}
