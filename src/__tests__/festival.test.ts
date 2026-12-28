/** 节气活动：展示窗口判定、数九计时与签文抽取的边界 */
import { describe, expect, it } from 'vitest'
import {
  dayOfYear,
  daysInMonth,
  daysInYear,
  daysUntilWindow,
  daysUntilWindowEnd,
  formatWindow,
  formatWindowLabel,
  isWithinWindow,
  monthDayToDayOfYear,
  parseMonthDay,
  pickBySeed,
  shujiuDay,
  shujiuPeriod,
  toLocalDateKey,
  windowStatus,
} from '../lib/festival'

const d = (y: number, m: number, day: number): Date => new Date(y, m - 1, day)

describe('日期解析', () => {
  it('合法的 MM-DD 被解析，非法的一律 null', () => {
    expect(parseMonthDay('12-21')).toEqual({ month: 12, day: 21 })
    expect(parseMonthDay(' 1-5 ')).toEqual({ month: 1, day: 5 })
    expect(parseMonthDay('12/21')).toBeNull()
    expect(parseMonthDay('13-01')).toBeNull()
    expect(parseMonthDay('00-10')).toBeNull()
    expect(parseMonthDay('12-32')).toBeNull()
    expect(parseMonthDay('')).toBeNull()
  })

  it('月份天数按闰年正确给出', () => {
    expect(daysInMonth(2026, 2)).toBe(28)
    expect(daysInMonth(2024, 2)).toBe(29)
    expect(daysInMonth(2026, 12)).toBe(31)
  })

  it('年长度区分闰年', () => {
    expect(daysInYear(2026)).toBe(365)
    expect(daysInYear(2024)).toBe(366)
  })

  it('年内第几天：元旦为 1', () => {
    expect(dayOfYear(d(2026, 1, 1))).toBe(1)
    expect(dayOfYear(d(2026, 12, 31))).toBe(365)
    expect(dayOfYear(d(2024, 12, 31))).toBe(366)
  })

  it('MM-DD 转年内第几天，月末日超出时取当月最后一天', () => {
    expect(monthDayToDayOfYear('12-21', 2026)).toBe(355)
    expect(monthDayToDayOfYear('02-29', 2024)).toBe(60)
    expect(monthDayToDayOfYear('02-29', 2026)).toBe(59)
    expect(monthDayToDayOfYear('13-01', 2026)).toBeNull()
  })
})

describe('展示窗口', () => {
  it('落在窗口内的日期被判定为进行中', () => {
    expect(isWithinWindow(d(2026, 12, 20), '12-18', '12-26')).toBe(true)
    expect(isWithinWindow(d(2026, 12, 18), '12-18', '12-26')).toBe(true)
    expect(isWithinWindow(d(2026, 12, 26), '12-18', '12-26')).toBe(true)
  })

  it('窗口外的日期不在窗口内', () => {
    expect(isWithinWindow(d(2026, 12, 17), '12-18', '12-26')).toBe(false)
    expect(isWithinWindow(d(2026, 12, 27), '12-18', '12-26')).toBe(false)
  })

  it('跨年窗口：年初几天仍属于上一轮窗口', () => {
    expect(isWithinWindow(d(2026, 1, 3), '12-20', '01-05')).toBe(true)
    expect(isWithinWindow(d(2026, 12, 25), '12-20', '01-05')).toBe(true)
    expect(isWithinWindow(d(2026, 1, 10), '12-20', '01-05')).toBe(false)
  })

  it('窗口非法时一律不在窗口内', () => {
    expect(isWithinWindow(d(2026, 12, 20), 'bad', '12-26')).toBe(false)
  })

  it('距离下一个窗口开启的天数', () => {
    expect(daysUntilWindow(d(2026, 12, 10), '12-18')).toBe(8)
    expect(daysUntilWindow(d(2026, 12, 18), '12-18')).toBe(0)
    expect(daysUntilWindow(d(2026, 12, 20), '12-18')).toBe(363)
    expect(daysUntilWindow(d(2026, 12, 20), 'bad')).toBeNull()
  })

  it('元旦窗口：12 月倒计时到 1 月 1 日，当天开启', () => {
    expect(daysUntilWindow(d(2026, 12, 28), '01-01')).toBe(4)
    expect(daysUntilWindow(d(2026, 12, 31), '01-01')).toBe(1)
    expect(daysUntilWindow(d(2027, 1, 1), '01-01')).toBe(0)
  })
})

describe('数九', () => {
  it('冬至当天是数九第 1 日，次日为第 2 日', () => {
    expect(shujiuDay(d(2026, 12, 21), '12-21')).toBe(1)
    expect(shujiuDay(d(2026, 12, 22), '12-21')).toBe(2)
    expect(shujiuDay(d(2026, 12, 25), '12-21')).toBe(5)
  })

  it('冬至之前不入九', () => {
    expect(shujiuDay(d(2026, 12, 20), '12-21')).toBe(0)
  })

  it('数九跨年：元旦仍在数九中', () => {
    expect(shujiuDay(d(2027, 1, 1), '12-21')).toBe(12)
    expect(shujiuDay(d(2027, 1, 10), '12-21')).toBe(21)
  })

  it('出九之后不再计数（第 81 日是最后一天，次日出九）', () => {
    expect(shujiuDay(d(2027, 3, 11), '12-21')).toBe(81)
    expect(shujiuDay(d(2027, 3, 12), '12-21')).toBe(0)
  })

  it('第 N 天落在第几九', () => {
    expect(shujiuPeriod(1)).toBe(1)
    expect(shujiuPeriod(9)).toBe(1)
    expect(shujiuPeriod(10)).toBe(2)
    expect(shujiuPeriod(81)).toBe(9)
    expect(shujiuPeriod(0)).toBe(0)
    expect(shujiuPeriod(82)).toBe(0)
  })
})

describe('签文抽取', () => {
  it('同一个种子总是取到同一项', () => {
    const pool = ['一九', '二九', '三九'] as const
    expect(pickBySeed(pool, 7)).toBe(pickBySeed(pool, 7))
  })

  it('不同种子能覆盖到不同项', () => {
    const pool = ['一九', '二九', '三九', '四九'] as const
    const hits = new Set([0, 1, 2, 3, 4, 5].map((s) => pickBySeed(pool, s)))
    expect(hits.size).toBeGreaterThan(1)
  })

  it('空池返回 null', () => {
    expect(pickBySeed([], 1)).toBeNull()
  })
})

describe('本地日期键', () => {
  it('格式为 YYYY-MM-DD', () => {
    expect(toLocalDateKey(d(2026, 12, 5))).toBe('2026-12-05')
    expect(toLocalDateKey(d(2026, 1, 31))).toBe('2026-01-31')
  })
})

describe('窗口文案', () => {
  it('由窗口起止推导，不依赖手写文案', () => {
    expect(formatWindow('12-18', '12-26')).toBe('12 月 18 日 — 12 月 26 日')
    expect(formatWindow('1-5', '02-09')).toBe('1 月 5 日 — 2 月 9 日')
  })

  it('窗口非法时返回空串', () => {
    expect(formatWindow('bad', '12-26')).toBe('')
  })

  it('单日活动只写一个日期', () => {
    expect(formatWindowLabel('12-24', '12-24')).toBe('12 月 24 日')
    expect(formatWindowLabel('12-18', '12-26')).toBe('12 月 18 日 — 12 月 26 日')
    expect(formatWindowLabel('bad', 'bad')).toBe('')
  })
})

describe('窗口三态', () => {
  it('正在进行 / 即将开始 / 已结束分得清', () => {
    expect(windowStatus(d(2026, 12, 24), '12-24', '12-24')).toBe('ongoing')
    expect(windowStatus(d(2026, 12, 23), '12-24', '12-24')).toBe('upcoming')
    expect(windowStatus(d(2026, 12, 25), '12-24', '12-24')).toBe('ended')
  })

  it('跨年窗口：年初在窗口内，窗口之间是即将开始', () => {
    expect(windowStatus(d(2027, 1, 3), '12-20', '01-05')).toBe('ongoing')
    expect(windowStatus(d(2026, 12, 28), '12-20', '01-05')).toBe('ongoing')
    expect(windowStatus(d(2027, 1, 10), '12-20', '01-05')).toBe('upcoming')
    expect(windowStatus(d(2026, 12, 15), '12-20', '01-05')).toBe('upcoming')
  })

  it('元旦窗口：12 月是即将开始，1 月 1 日进行中，1 月 2 日回到即将开始（明年）', () => {
    expect(windowStatus(d(2026, 12, 28), '01-01', '01-01')).toBe('upcoming')
    expect(windowStatus(d(2026, 12, 31), '01-01', '01-01')).toBe('upcoming')
    expect(windowStatus(d(2027, 1, 1), '01-01', '01-01')).toBe('ongoing')
    expect(windowStatus(d(2027, 1, 2), '01-01', '01-01')).toBe('upcoming')
    // 从元旦开始的多日窗口同样全年按“下一次是明年元旦”处理
    expect(windowStatus(d(2026, 12, 31), '01-01', '01-05')).toBe('upcoming')
    expect(windowStatus(d(2027, 1, 3), '01-01', '01-05')).toBe('ongoing')
    expect(windowStatus(d(2027, 1, 6), '01-01', '01-05')).toBe('upcoming')
  })

  it('窗口非法时不会误判为正在进行', () => {
    expect(windowStatus(d(2026, 12, 24), 'bad', '12-24')).toBe('ended')
    expect(windowStatus(d(2026, 12, 24), '12-24', 'bad')).toBe('ended')
  })

  it('距离窗口结束还有几天（今天就是最后一天为 0）', () => {
    expect(daysUntilWindowEnd(d(2026, 12, 24), '12-24')).toBe(0)
    expect(daysUntilWindowEnd(d(2026, 12, 24), '12-26')).toBe(2)
    expect(daysUntilWindowEnd(d(2026, 12, 27), '12-26')).toBe(364)
    expect(daysUntilWindowEnd(d(2026, 12, 24), 'bad')).toBeNull()
  })
})
