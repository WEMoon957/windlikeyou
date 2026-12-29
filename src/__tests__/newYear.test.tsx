/**
 * 元旦 · 岁启新元：数据、日期上线、玩法隔离与页面自动展示。
 * 重点：无需改代码，1 月 1 日当天自动成为进行中活动并弹出/上首页入口。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import EventEntries from '../components/EventEntries'
import Events from '../pages/Events'
import { FESTIVAL_CATEGORY, festivalEvents } from '../data/events'
import type { FestivalEvent } from '../data/events'
import {
  addWish,
  drawFortune,
  eventSlotKey,
  fortuneView,
  lightLantern,
  readFortuneEntries,
  readLightEntries,
  readWishes,
  writeFortuneEntries,
  writeLightEntries,
  writeWishes,
} from '../lib/eventPlay'
import type { KeyValueStore } from '../lib/eventPlay'
import { isWithinWindow, windowStatus } from '../lib/festival'
import { ongoingEvents, selectPromoEvent } from '../lib/eventPromo'
import { msUntilNextLocalMidnight } from '../lib/useEventNow'

const EVENT_ID = 'new-year-day'
const event = festivalEvents.find((e) => e.id === EVENT_ID) as FestivalEvent
const d = (y: number, m: number, day: number, h = 12, min = 0): Date => new Date(y, m - 1, day, h, min)

const memoryStore = () => {
  const data = new Map<string, string>()
  const store: KeyValueStore = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value)
      return true
    },
  }
  return { store, data }
}

const render = (node: ReactElement): string => renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>)

afterEach(() => {
  vi.useRealTimers()
})

describe('元旦活动数据', () => {
  it('归入统一的「节日活动」集合，不再细分活动类别', () => {
    expect(event).toBeDefined()
    expect(FESTIVAL_CATEGORY).toBe('节日活动')
    expect('kind' in event).toBe(false)
    expect(festivalEvents.every((e) => !('kind' in e))).toBe(true)
  })

  it('窗口固定为每年公历 1 月 1 日，主视觉、祝福与四种玩法齐备', () => {
    expect(event.name).toBe('元旦')
    expect(event.title).toBe('岁启新元')
    expect(event.window).toEqual({ from: '01-01', to: '01-01' })
    expect(event.solstice).toBeUndefined()
    expect(event.image).toBe('images/events/new-year-hero.webp')
    expect(event.imageAlt.length).toBeGreaterThan(10)
    expect(event.blessing).toContain('新岁')
    expect(event.cta).toEqual({ label: '进入活动', target: 'lantern' })
    expect(event.paragraphs.length).toBeGreaterThanOrEqual(3)
    expect(event.facts).toHaveLength(4)
    expect(event.lantern?.blessings.length).toBeGreaterThanOrEqual(5)
    expect(event.fortune?.draws.length).toBeGreaterThanOrEqual(5)
    expect(event.wish?.maxLength).toBeGreaterThan(0)
    expect(event.letter?.prefill.title).toBe('新岁启封')
  })
})

describe('上线与下线：1 月 1 日自动生效', () => {
  it('12 月是即将开始，1 月 1 日进行中，1 月 2 日不再进行', () => {
    expect(windowStatus(d(2026, 12, 28), event.window.from, event.window.to)).toBe('upcoming')
    expect(windowStatus(d(2026, 12, 31, 23, 59), event.window.from, event.window.to)).toBe('upcoming')
    expect(isWithinWindow(d(2026, 12, 31), event.window.from, event.window.to)).toBe(false)

    expect(windowStatus(d(2027, 1, 1, 0, 0), event.window.from, event.window.to)).toBe('ongoing')
    expect(windowStatus(d(2027, 1, 1, 23, 59), event.window.from, event.window.to)).toBe('ongoing')
    expect(isWithinWindow(d(2027, 1, 1), event.window.from, event.window.to)).toBe(true)

    expect(windowStatus(d(2027, 1, 2, 0, 0), event.window.from, event.window.to)).toBe('upcoming')
    expect(isWithinWindow(d(2027, 1, 2), event.window.from, event.window.to)).toBe(false)
  })

  it('12 月 28 日不提前上线；1 月 1 日自动成为唯一进行中的活动并接管首页弹窗', () => {
    expect(ongoingEvents(festivalEvents, d(2026, 12, 28)).map((e) => e.id)).not.toContain(EVENT_ID)
    expect(selectPromoEvent(festivalEvents, d(2026, 12, 28), new Set())).toBeNull()

    const newYear = d(2027, 1, 1, 9, 0)
    expect(ongoingEvents(festivalEvents, newYear).map((e) => e.id)).toEqual([EVENT_ID])
    expect(selectPromoEvent(festivalEvents, newYear, new Set())?.id).toBe(EVENT_ID)
    // 同一天内本次会话弹过一次后不再重复打扰
    expect(selectPromoEvent(festivalEvents, newYear, new Set([EVENT_ID]))).toBeNull()
    expect(ongoingEvents(festivalEvents, d(2027, 1, 2)).map((e) => e.id)).not.toContain(EVENT_ID)
  })
})

describe('跨零点自动刷新', () => {
  it('计算到下一个本地零点的毫秒数（含 50ms 缓冲），覆盖跨日、跨月与跨年', () => {
    expect(msUntilNextLocalMidnight(new Date(2026, 11, 31, 23, 59, 30, 0))).toBe(30_050)
    expect(msUntilNextLocalMidnight(new Date(2026, 11, 31, 23, 59, 59, 950))).toBe(100)
    expect(msUntilNextLocalMidnight(new Date(2027, 0, 1, 0, 0, 0, 0))).toBe(86_400_050)
  })
})

describe('元旦玩法', () => {
  it('点灯、抽签、心愿各用独立存储键，元旦当天各只产生一条记录', () => {
    const { store, data } = memoryStore()
    const now = d(2027, 1, 1, 9, 0)

    const lit = lightLantern([], '2027-01-01', event.lantern!.blessings.length, now)
    expect(lit.entry).not.toBeNull()
    writeLightEntries(store, EVENT_ID, lit.entries)
    expect(readLightEntries(store, EVENT_ID)).toHaveLength(1)

    const secondLit = lightLantern(readLightEntries(store, EVENT_ID), '2027-01-01', event.lantern!.blessings.length, now)
    expect(secondLit.alreadyLit).toBe(true)

    const drawn = drawFortune([], '2027-01-01', event.fortune!.draws.length, now)
    expect(fortuneView(drawn.entries, '2027-01-01').state).toBe('revealed')
    writeFortuneEntries(store, EVENT_ID, drawn.entries)
    expect(readFortuneEntries(store, EVENT_ID)).toHaveLength(1)

    const wishes = addWish([], '愿新岁平安顺遂', now, event.wish!.maxLength)
    writeWishes(store, EVENT_ID, wishes)
    expect(readWishes(store, EVENT_ID)).toHaveLength(1)

    expect([...data.keys()].sort()).toEqual([
      eventSlotKey(EVENT_ID, 'fortune'),
      eventSlotKey(EVENT_ID, 'light'),
      eventSlotKey(EVENT_ID, 'wish'),
    ])
    expect(data.has('qf-rk:event:new-year-day')).toBe(false)
  })
})

describe('页面自动上线', () => {
  it('1 月 1 日：首页入口与活动页都出现元旦，无需额外操作', () => {
    vi.useFakeTimers()
    vi.setSystemTime(d(2027, 1, 1, 8, 0))

    const entries = render(<EventEntries />)
    expect(entries).toContain('元旦 · 岁启新元')
    expect(entries).toContain('/events#new-year-day')

    const page = render(<Events />)
    expect(page).toContain('id="new-year-day"')
    expect(page).toContain('岁启新元')
    expect(page).toContain('正在进行')
    expect(page).toContain(event.lantern!.title)
    expect(page).toContain(event.fortune!.title)
    expect(page).toContain(event.wish!.title)
    expect(page).toContain(event.letter!.action)
  })

  it('12 月 28 日：活动未上线，只在“其他活动”显示即将开始', () => {
    vi.useFakeTimers()
    vi.setSystemTime(d(2026, 12, 28, 9, 0))

    const entries = render(<EventEntries />)
    expect(entries).not.toContain('元旦 · 岁启新元')

    const page = render(<Events />)
    expect(page).not.toContain('id="new-year-day"')
    expect(page).toContain('元旦')
    expect(page).toContain('即将开始 · 4 天后')
  })
})
