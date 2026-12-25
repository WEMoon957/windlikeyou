/**
 * 圣诞节 · 星灯赠礼：日期判定、拆礼物、预填与共存。
 *
 * 覆盖：12 月 25 日当天 / 前一天不提前 / 后一天已结束 / 跨年 / 本地时区、
 * 礼物每日一次、拆开前密封、拆开后显示、独立存储、与冬至和平安夜共存、
 * 如意坊预填与不覆盖草稿、活动结束后记录保留。
 */
import { describe, expect, it } from 'vitest'
import { festivalEvents, festivalKindOf } from '../data/events'
import type { FestivalEvent } from '../data/events'
import { ongoingEvents, selectPromoEvent } from '../lib/eventPromo'
import {
  eventSlotKey,
  giftView,
  hasEventRecords,
  openGift,
  readGiftEntries,
  readLegacyDraws,
  writeGiftEntries,
  writeLightEntries,
} from '../lib/eventPlay'
import type { KeyValueStore } from '../lib/eventPlay'
import { isWithinWindow, toLocalDateKey, windowStatus } from '../lib/festival'
import { resolveLetterPrefill } from '../lib/letterPrefill'

const EVENT_ID = 'christmas-day-star-lantern'
const EVE_ID = 'christmas-eve-maple-lantern'
const DONGZHI_ID = 'dongzhi'
const DONGZHI_KEY = 'qf-rk:event:dongzhi'

const event = festivalEvents.find((e) => e.id === EVENT_ID) as FestivalEvent
const gift = event.gift!
const lantern = event.lantern!
const RECIPIENTS = ['若葵', '李俊颖', '萧如玉', '芈琳娜', '李烨', '烈', '苍', '玄霄']

const d = (y: number, m: number, day: number, h = 12, min = 0): Date =>
  new Date(y, m - 1, day, h, min)

const memoryStore = (initial: Record<string, string> = {}) => {
  const data = new Map(Object.entries(initial))
  const writes: string[] = []
  const store: KeyValueStore & { data: Map<string, string>; writes: string[] } = {
    data,
    writes,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value)
      writes.push(key)
      return true
    },
  }
  return store
}

const withTz = (tz: string, fn: () => void): void => {
  const prev = process.env.TZ
  process.env.TZ = tz
  try {
    fn()
  } finally {
    if (prev === undefined) delete process.env.TZ
    else process.env.TZ = prev
  }
}

describe('活动数据', () => {
  it('是独立的节日特别企划，不是节气', () => {
    expect(event.kind).toBe('seasonal_festival')
    const solarTerms = festivalEvents.filter((e) => festivalKindOf(e) === 'solar_term')
    expect(solarTerms.map((e) => e.id)).toEqual([DONGZHI_ID])
  })

  it('窗口是 12 月 25 日当天，与平安夜分开', () => {
    expect(event.window).toEqual({ from: '12-25', to: '12-25' })
    expect(event.id).not.toBe(EVE_ID)
    const eve = festivalEvents.find((e) => e.id === EVE_ID) as FestivalEvent
    expect(eve.window).toEqual({ from: '12-24', to: '12-24' })
  })

  it('主视觉、祝福与四种玩法齐备', () => {
    expect(event.image).toBe('images/events/christmas-day-hero.webp')
    expect(event.blessing).toBe('愿今夜星光落满檐角，所赠之人皆得欢喜。')
    expect(event.name).toBe('圣诞节')
    expect(event.title).toBe('星灯赠礼')
    expect(gift.gifts.length).toBeGreaterThanOrEqual(5)
    expect(lantern.blessings.length).toBeGreaterThanOrEqual(5)
    expect(event.fortune!.draws.length).toBeGreaterThanOrEqual(5)
    expect(event.letter?.prefill.title).toBe('圣诞夜的赠言')
  })
})

describe('日期判定', () => {
  it('12 月 25 日是圣诞节', () => {
    expect(windowStatus(d(2026, 12, 25), event.window.from, event.window.to)).toBe('ongoing')
    expect(windowStatus(d(2026, 12, 25, 0, 0), event.window.from, event.window.to)).toBe('ongoing')
    expect(windowStatus(d(2026, 12, 25, 23, 59), event.window.from, event.window.to)).toBe('ongoing')
  })

  it('12 月 24 日不会提前，12 月 26 日不再进行', () => {
    expect(windowStatus(d(2026, 12, 24), event.window.from, event.window.to)).toBe('upcoming')
    expect(isWithinWindow(d(2026, 12, 24), event.window.from, event.window.to)).toBe(false)
    expect(windowStatus(d(2026, 12, 26), event.window.from, event.window.to)).toBe('ended')
  })

  it('跨年前后都不算圣诞节', () => {
    expect(windowStatus(d(2026, 12, 31), event.window.from, event.window.to)).toBe('ended')
    expect(windowStatus(d(2027, 1, 1), event.window.from, event.window.to)).not.toBe('ongoing')
    expect(windowStatus(d(2027, 12, 25), event.window.from, event.window.to)).toBe('ongoing')
  })

  it('按本地自然日判定，不看 UTC 日期', () => {
    withTz('Asia/Shanghai', () => {
      const t = new Date('2026-12-24T16:30:00Z') // UTC 是 24 日，本地已是 25 日
      expect(t.toISOString().slice(0, 10)).toBe('2026-12-24')
      expect(toLocalDateKey(t)).toBe('2026-12-25')
      expect(windowStatus(t, event.window.from, event.window.to)).toBe('ongoing')
    })
    withTz('America/New_York', () => {
      const t = new Date('2026-12-25T02:00:00Z') // UTC 是 25 日，本地还是 24 日
      expect(toLocalDateKey(t)).toBe('2026-12-24')
      expect(windowStatus(t, event.window.from, event.window.to)).toBe('upcoming')
    })
  })
})

describe('拆礼物', () => {
  const now = d(2026, 12, 25, 20, 0)

  it('拆开前是密封的', () => {
    expect(giftView([], '2026-12-25')).toEqual({ state: 'sealed', entry: null })
  })

  it('第一次拆开得到一份礼物，下标落在礼物池内', () => {
    const result = openGift([], '2026-12-25', gift.gifts.length, now)
    expect(result.alreadyDrawn).toBe(false)
    expect(result.entries).toHaveLength(1)
    expect(result.entry!.index).toBeGreaterThanOrEqual(0)
    expect(result.entry!.index).toBeLessThan(gift.gifts.length)
  })

  it('同一天不能拆第二份', () => {
    const first = openGift([], '2026-12-25', gift.gifts.length, now)
    const second = openGift(first.entries, '2026-12-25', gift.gifts.length, d(2026, 12, 25, 23, 0))
    expect(second.alreadyDrawn).toBe(true)
    expect(second.entries).toHaveLength(1)
    expect(second.entry).toEqual(first.entry)
  })

  it('拆开后可以反复查看当天结果', () => {
    const result = openGift([], '2026-12-25', gift.gifts.length, now)
    const view = giftView(result.entries, '2026-12-25')
    expect(view.state).toBe('revealed')
    expect(view.entry?.index).toBe(result.entry?.index)
  })

  it('隔天可以再拆一份', () => {
    const first = openGift([], '2026-12-25', gift.gifts.length, now)
    const next = openGift(first.entries, '2026-12-26', gift.gifts.length, d(2026, 12, 26, 9, 0))
    expect(next.alreadyDrawn).toBe(false)
    expect(next.entries).toHaveLength(2)
  })

  it('礼物写入自己的键，不碰平安夜与冬至', () => {
    const legacy = JSON.stringify({ drawn: [0], lastDate: '2026-12-21' })
    const store = memoryStore({ [DONGZHI_KEY]: legacy })
    const result = openGift([], '2026-12-25', gift.gifts.length, now)
    writeGiftEntries(store, EVENT_ID, result.entries)
    writeLightEntries(store, EVE_ID, [{ date: '2026-12-24', blessing: 0, at: '' }])

    expect(store.writes).toContain(eventSlotKey(EVENT_ID, 'gift'))
    expect(store.data.get(DONGZHI_KEY)).toBe(legacy)
    expect(store.data.get(eventSlotKey(EVE_ID, 'light'))).toBeTruthy()
    expect(store.data.has(eventSlotKey(EVENT_ID, 'fortune'))).toBe(false)
    expect(readGiftEntries(store, EVENT_ID)).toHaveLength(1)
    expect(readLegacyDraws(store, DONGZHI_ID)).toEqual({ drawn: [0], lastDate: '2026-12-21' })
  })
})

describe('与冬至、平安夜共存', () => {
  it('12 月 25 日：圣诞节与冬至同时进行，平安夜已结束', () => {
    const active = ongoingEvents(festivalEvents, d(2026, 12, 25, 20, 0))
    expect(active.map((e) => e.id).sort()).toEqual([DONGZHI_ID, EVENT_ID].sort())
  })

  it('12 月 25 日弹窗只弹圣诞节', () => {
    expect(selectPromoEvent(festivalEvents, d(2026, 12, 25, 20, 0), new Set())?.id).toBe(EVENT_ID)
  })

  it('12 月 24 日仍然弹平安夜，圣诞节不抢', () => {
    expect(selectPromoEvent(festivalEvents, d(2026, 12, 24, 20, 0), new Set())?.id).toBe(EVE_ID)
  })

  it('本次会话弹过一次就不再弹', () => {
    expect(selectPromoEvent(festivalEvents, d(2026, 12, 25, 20, 0), new Set([EVENT_ID]))).toBeNull()
  })
})

describe('如意坊预填', () => {
  const prefill = event.letter!.prefill

  it('空草稿会被预填主题与正文', () => {
    const result = resolveLetterPrefill(
      { to: '若葵', title: '', body: '' },
      { title: prefill.title, body: prefill.body },
      RECIPIENTS,
      '若葵',
    )
    expect(result.draft.title).toBe('圣诞夜的赠言')
    expect(result.draft.body).toBe(prefill.body)
    expect(result.applied).toEqual({ to: false, title: true, body: true })
  })

  it('已有草稿绝不覆盖', () => {
    const draft = { to: '苍', title: '我自己的标题', body: '我写了一半的信' }
    const result = resolveLetterPrefill(
      draft,
      { to: '若葵', title: prefill.title, body: prefill.body },
      RECIPIENTS,
      '若葵',
    )
    expect(result.draft).toEqual(draft)
    expect(result.applied).toEqual({ to: false, title: false, body: false })
  })
})

describe('活动结束后记录保留', () => {
  it('12 月 26 日仍然读得到礼物记录', () => {
    const store = memoryStore()
    const result = openGift([], '2026-12-25', gift.gifts.length, d(2026, 12, 25, 20, 0))
    writeGiftEntries(store, EVENT_ID, result.entries)

    expect(windowStatus(d(2026, 12, 26), event.window.from, event.window.to)).toBe('ended')
    expect(hasEventRecords(store, EVENT_ID)).toBe(true)
    expect(readGiftEntries(store, EVENT_ID)).toHaveLength(1)
  })
})