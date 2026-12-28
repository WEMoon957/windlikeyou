/**
 * 节日活动的时间工具：展示窗口判定、数九计时与签文抽取。
 * 全部是纯函数，边界（跨年窗口、闰年、窗口首末日）都有单测覆盖。
 *
 * 约定：所有判定都按「用户本地自然日」计算——取 Date 的本地年/月/日分量，
 * 再用 UTC 做纯日期算术（避免夏令时误差），不使用 toISOString 之类的 UTC 日期。
 */

const DAY_MS = 86_400_000

/** 解析 'MM-DD'；格式非法返回 null */
export function parseMonthDay(value: string): { month: number; day: number } | null {
  const m = /^(\d{1,2})-(\d{1,2})$/.exec(value.trim())
  if (!m) return null
  const month = Number(m[1])
  const day = Number(m[2])
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  return { month, day }
}

/** 某年某月的天数（month 为 1-based） */
export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

/** 某年总天数 */
export function daysInYear(year: number): number {
  return Math.round((Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / DAY_MS)
}

/** 某天是当年的第几天（1-based）；按 UTC 分量计算，避免夏令时造成误差 */
export function dayOfYear(date: Date): number {
  const y = date.getFullYear()
  const start = Date.UTC(y, 0, 1)
  const cur = Date.UTC(y, date.getMonth(), date.getDate())
  return Math.floor((cur - start) / DAY_MS) + 1
}

/** 'MM-DD' 在给定年份中的第几天（1-based） */
export function monthDayToDayOfYear(value: string, year: number): number | null {
  const md = parseMonthDay(value)
  if (!md) return null
  const day = Math.min(md.day, daysInMonth(year, md.month))
  return Math.floor((Date.UTC(year, md.month - 1, day) - Date.UTC(year, 0, 1)) / DAY_MS) + 1
}

/**
 * 判断某天是否落在展示窗口内。
 * 窗口按每年循环；from 晚于 to 视为跨年窗口（如 12-20 → 01-05）。
 */
export function isWithinWindow(now: Date, from: string, to: string): boolean {
  const year = now.getFullYear()
  const doy = dayOfYear(now)
  const start = monthDayToDayOfYear(from, year)
  const end = monthDayToDayOfYear(to, year)
  if (start === null || end === null) return false
  if (start <= end) return doy >= start && doy <= end
  // 跨年：12-20 → 01-05。年初那几天属于「去年十二月开始」的那一轮窗口
  return doy >= start || doy <= end
}

/** 展示窗口的三态：即将开始 / 正在举行 / 已结束 */
export type WindowStatus = 'upcoming' | 'ongoing' | 'ended'

/**
 * 判定某天相对展示窗口的状态（按本地自然日）。
 *
 * - ongoing：今天落在窗口内；
 * - upcoming：今年的窗口还没开始（跨年窗口同理，年初那几天已由 ongoing 覆盖）；
 * - ended：今年的窗口已经过去。
 *
 * 窗口非法时返回 ended：宁可显示为「已结束」，也不把日期误判成正在举行。
 */
export function windowStatus(now: Date, from: string, to: string): WindowStatus {
  if (isWithinWindow(now, from, to)) return 'ongoing'
  const year = now.getFullYear()
  const start = monthDayToDayOfYear(from, year)
  const end = monthDayToDayOfYear(to, year)
  if (start === null || end === null) return 'ended'
  const doy = dayOfYear(now)
  // 从元旦开始的窗口（如 01-01 当天或 01-01 → 01-05）：本年度窗口结束后，
  // 下一次开启就在明年元旦，因此剩余日子都应视为“即将开始”，而不是“已结束”。
  if (start === 1) return 'upcoming'
  if (start <= end) return doy < start ? 'upcoming' : 'ended'
  // 跨年窗口：不在窗口内的日子一定还没到今年的起点
  return 'upcoming'
}

/** 距离下一个窗口开启还有几天（0 = 今天就是起始日） */
export function daysUntilWindow(now: Date, from: string): number | null {
  const year = now.getFullYear()
  const start = monthDayToDayOfYear(from, year)
  if (start === null) return null
  const doy = dayOfYear(now)
  // 起始日当天返回 0（今天就是窗口第一天），而不是等到明年
  if (doy <= start) return start - doy
  const next = monthDayToDayOfYear(from, year + 1)
  if (next === null) return null
  return next + daysInYear(year) - doy
}

/** 距离窗口结束还有几天（0 = 今天就是最后一天）；已过则返回到下一次结束的天数 */
export function daysUntilWindowEnd(now: Date, to: string): number | null {
  const year = now.getFullYear()
  const end = monthDayToDayOfYear(to, year)
  if (end === null) return null
  const doy = dayOfYear(now)
  if (doy <= end) return end - doy
  const next = monthDayToDayOfYear(to, year + 1)
  if (next === null) return null
  return next + daysInYear(year) - doy
}

/**
 * 数九第几天（1..81），以冬至为第一天。
 * 冬至在十二月，数九会跨到次年一月，因此按「距冬至的天数」正向计算。
 * 不在数九区间内（未入九或已出九）返回 0。
 */
export function shujiuDay(now: Date, solstice: string): number {
  const md = parseMonthDay(solstice)
  if (!md) return 0
  const y = now.getFullYear()
  const cur = Date.UTC(y, now.getMonth(), now.getDate())
  const startThisYear = Date.UTC(y, md.month - 1, Math.min(md.day, daysInMonth(y, md.month)))
  const start = cur >= startThisYear
    ? startThisYear
    : Date.UTC(y - 1, md.month - 1, Math.min(md.day, daysInMonth(y - 1, md.month)))
  const diff = Math.round((cur - start) / DAY_MS)
  if (diff < 0 || diff >= 81) return 0
  return diff + 1
}

/** 数九第 N 天落在「一九 ~ 九九」中的第几九（1..9；不在区间内返回 0） */
export function shujiuPeriod(day: number): number {
  if (day < 1 || day > 81) return 0
  return Math.ceil(day / 9)
}

/** 按种子确定性地取一项（同样的种子总是同一项，便于单测） */
export function pickBySeed<T>(pool: readonly T[], seed: number): T | null {
  if (pool.length === 0) return null
  const idx = Math.abs(Math.trunc(seed)) % pool.length
  return pool[idx]
}

/**
 * 由展示窗口生成可读文案，如「12 月 18 日 — 12 月 26 日」。
 * 从 window.from / window.to 推导，避免手写文案与实际窗口对不上。
 */
export function formatWindow(from: string, to: string): string {
  const f = parseMonthDay(from)
  const t = parseMonthDay(to)
  if (!f || !t) return ''
  return `${f.month} 月 ${f.day} 日 — ${t.month} 月 ${t.day} 日`
}

/** 单日活动只写一个日期：「12 月 24 日」；多日窗口沿用 formatWindow */
export function formatWindowLabel(from: string, to: string): string {
  const f = parseMonthDay(from)
  const t = parseMonthDay(to)
  if (!f || !t) return ''
  if (f.month === t.month && f.day === t.day) return `${f.month} 月 ${f.day} 日`
  return formatWindow(from, to)
}

/** 本地日期的 YYYY-MM-DD（用于「今日已抽」判定） */
export function toLocalDateKey(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}
