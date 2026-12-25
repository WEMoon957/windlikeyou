/**
 * 平安夜活动页的渲染测试（服务端渲染成静态标记，不需要浏览器环境）。
 *
 * 覆盖清单（对应任务要求的 6、7、14、16、17、18）：
 * 祝签密封 / 拆开、PC 与手机端页面显示、与冬至并列、活动结束后只陈列记录。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import EventEntries from '../components/EventEntries'
import EventFortune from '../components/EventFortune'
import EventGift from '../components/EventGift'
import { festivalEvents } from '../data/events'
import type { FestivalEvent } from '../data/events'
import { drawFortune, openGift, writeFortuneEntries, writeGiftEntries, writeLightEntries } from '../lib/eventPlay'
import type { KeyValueStore } from '../lib/eventPlay'
import Events, { EventPanel } from '../pages/Events'

const EVENT_ID = 'christmas-eve-maple-lantern'
const event = festivalEvents.find((e) => e.id === EVENT_ID) as FestivalEvent
const fortune = event.fortune!
const lantern = event.lantern!

const XMAS_ID = 'christmas-day-star-lantern'
const xmas = festivalEvents.find((e) => e.id === XMAS_ID) as FestivalEvent
const xmasGift = xmas.gift!

const d = (y: number, m: number, day: number, h = 12, min = 0): Date =>
  new Date(y, m - 1, day, h, min)

const memoryStore = (initial: Record<string, string> = {}): KeyValueStore => {
  const data = new Map(Object.entries(initial))
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value)
      return true
    },
  }
}

const render = (node: ReactElement): string =>
  renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>)

const countLanterns = (html: string): number => (html.match(/class="maple-lantern"/g) ?? []).length

afterEach(() => {
  vi.useRealTimers()
})

describe('祝签：抽取前密封、抽取后显示', () => {
  const now = d(2026, 12, 24, 20, 0)

  it('密封时页面里没有任何签文', () => {
    const html = render(
      <EventFortune
        event={event}
        fortune={fortune}
        today="2026-12-24"
        now={now}
        store={memoryStore()}
      />,
    )
    expect(html).toContain('签还没有拆')
    for (const draw of fortune.draws) {
      expect(html).not.toContain(draw.verse)
      expect(html).not.toContain(draw.wish)
    }
  })

  it('抽过之后显示当天那支签，按钮变为已抽', () => {
    const store = memoryStore()
    const result = drawFortune([], '2026-12-24', fortune.draws.length, now)
    writeFortuneEntries(store, EVENT_ID, result.entries)

    const html = render(
      <EventFortune event={event} fortune={fortune} today="2026-12-24" now={now} store={store} />,
    )
    const draw = fortune.draws[result.entry!.index]
    expect(html).toContain(draw.verse)
    expect(html).toContain(draw.wish)
    expect(html).toContain('今日已抽')
    expect(html).not.toContain('签还没有拆')
  })
})

describe('PC 与手机端页面显示', () => {
  const now = d(2026, 12, 24, 20, 0)

  const expectFullPage = (html: string): void => {
    expect(html).toContain('平安夜')
    expect(html).toContain('枫灯寄愿')
    expect(html).toContain(event.blessing!)
    expect(html).toContain('images/events/christmas-eve-hero.webp')
    expect(html).toContain('进入活动')
    expect(html).toContain(lantern.title)
    expect(html).toContain(fortune.title)
    expect(html).toContain(event.wish!.title)
    expect(html).toContain('平安夜的祝愿')
    expect(html).toContain('正在进行')
  }

  it('PC 端：主视觉、点灯、祝签、心愿、平安信齐全，挂七盏灯', () => {
    const html = render(
      <EventPanel
        event={event}
        now={now}
        today="2026-12-24"
        compact={false}
        locked={false}
        store={memoryStore()}
      />,
    )
    expectFullPage(html)
    expect(countLanterns(html)).toBe(7)
  })

  it('手机端：同样的内容齐全，挂五盏灯', () => {
    const html = render(
      <EventPanel
        event={event}
        now={now}
        today="2026-12-24"
        compact
        locked={false}
        store={memoryStore()}
      />,
    )
    expectFullPage(html)
    expect(countLanterns(html)).toBe(5)
  })
})

describe('与冬至并列', () => {
  it('活动页同时陈列冬至与平安夜', () => {
    vi.useFakeTimers()
    vi.setSystemTime(d(2026, 12, 24, 20, 0))
    const html = render(<Events />)
    expect(html).toContain('id="dongzhi"')
    expect(html).toContain(`id="${EVENT_ID}"`)
    expect(html).toContain('数九 · 送暖')
    expect(html).toContain('枫灯寄愿')
  })

  it('首页活动入口把两个活动并列出来', () => {
    vi.useFakeTimers()
    vi.setSystemTime(d(2026, 12, 24, 20, 0))
    const html = render(<EventEntries />)
    expect(html).toContain('平安夜 · 枫灯寄愿')
    expect(html).toContain('冬至 · 数九 · 送暖')
    expect(html).toContain('季节性节日')
  })
})

describe('圣诞礼物：拆开前密封、拆开后显示', () => {
  const now = d(2026, 12, 25, 20, 0)

  it('密封时页面里没有任何礼物内容', () => {
    const html = render(
      <EventGift event={xmas} gift={xmasGift} today="2026-12-25" now={now} store={memoryStore()} />,
    )
    expect(html).toContain('盒子还系着缎带')
    for (const item of xmasGift.gifts) {
      expect(html).not.toContain(item.label)
      expect(html).not.toContain(item.verse)
    }
  })

  it('拆开之后显示当天那份礼物，按钮变为已拆', () => {
    const store = memoryStore()
    const result = openGift([], '2026-12-25', xmasGift.gifts.length, now)
    writeGiftEntries(store, XMAS_ID, result.entries)

    const html = render(
      <EventGift event={xmas} gift={xmasGift} today="2026-12-25" now={now} store={store} />,
    )
    const item = xmasGift.gifts[result.entry!.index]
    expect(html).toContain(item.label)
    expect(html).toContain(item.verse)
    expect(html).toContain('今日已拆')
    expect(html).not.toContain('盒子还系着缎带')
  })

  it('活动结束后只陈列往期礼物，不再提供拆礼物按钮', () => {
    const store = memoryStore()
    writeGiftEntries(store, XMAS_ID, [{ date: '2026-12-25', index: 0, at: '2026-12-25T12:00:00.000Z' }])
    const html = render(
      <EventGift
        event={xmas}
        gift={xmasGift}
        today="2026-12-26"
        now={d(2026, 12, 26, 9, 0)}
        locked
        store={store}
      />,
    )
    expect(html).toContain(xmasGift.gifts[0].label)
    expect(html).not.toContain(xmasGift.action)
  })
})

describe('圣诞节页面显示', () => {
  const now = d(2026, 12, 25, 20, 0)

  const expectFullPage = (html: string): void => {
    expect(html).toContain('圣诞节')
    expect(html).toContain('星灯赠礼')
    expect(html).toContain(xmas.blessing!)
    expect(html).toContain('images/events/christmas-day-hero.webp')
    expect(html).toContain(xmas.lantern!.title)
    expect(html).toContain(xmasGift.title)
    expect(html).toContain(xmas.fortune!.title)
    expect(html).toContain(xmas.wish!.title)
    expect(html).toContain('圣诞夜的赠言')
    expect(html).toContain('正在进行')
  }

  it('PC 端：主视觉、点灯、礼物、祝签、心愿、圣诞信齐全，挂七盏灯', () => {
    const html = render(
      <EventPanel event={xmas} now={now} today="2026-12-25" compact={false} locked={false} store={memoryStore()} />,
    )
    expectFullPage(html)
    expect(countLanterns(html)).toBe(7)
  })

  it('手机端：同样的内容齐全，挂五盏灯', () => {
    const html = render(
      <EventPanel event={xmas} now={now} today="2026-12-25" compact locked={false} store={memoryStore()} />,
    )
    expectFullPage(html)
    expect(countLanterns(html)).toBe(5)
  })

  it('圣诞签的抬头是圣诞签，不沿用平安签文案', () => {
    const sealed = render(
      <EventFortune event={xmas} fortune={xmas.fortune!} today="2026-12-25" now={now} store={memoryStore()} />,
    )
    expect(sealed).toContain('圣诞夜 · 今日圣诞签')
    expect(sealed).not.toContain('平安签')

    const store = memoryStore()
    writeFortuneEntries(store, XMAS_ID, [{ date: '2026-12-25', index: 0, at: '' }])
    const opened = render(
      <EventFortune event={xmas} fortune={xmas.fortune!} today="2026-12-25" now={now} store={store} />,
    )
    expect(opened).toContain('今日圣诞签')
    expect(opened).not.toContain('平安签')
  })

  it('12 月 25 日：活动页与首页入口都出现圣诞节', () => {
    vi.useFakeTimers()
    vi.setSystemTime(d(2026, 12, 25, 20, 0))
    const page = render(<Events />)
    expect(page).toContain('id="' + XMAS_ID + '"')
    expect(page).toContain('id="dongzhi"')
    const home = render(<EventEntries />)
    expect(home).toContain('圣诞节 · 星灯赠礼')
  })
})

describe('活动结束后只陈列记录', () => {
  it('12 月 25 日：显示已结束、保留记录，不能再点灯与抽签', () => {
    const store = memoryStore()
    writeLightEntries(store, EVENT_ID, [{ date: '2026-12-24', blessing: 0, at: '2026-12-24T12:00:00.000Z' }])
    writeFortuneEntries(store, EVENT_ID, [{ date: '2026-12-24', index: 0, at: '2026-12-24T12:00:00.000Z' }])

    const html = render(
      <EventPanel
        event={event}
        now={d(2026, 12, 25, 9, 0)}
        today="2026-12-25"
        compact={false}
        locked
        store={store}
      />,
    )
    expect(html).toContain('已结束')
    expect(html).toContain(lantern.blessings[0])
    expect(html).toContain(fortune.draws[0].verse)
    // 不再提供点灯与抽签按钮，也不提供写信入口
    expect(html).not.toContain('>点亮今夜的枫灯</button>')
    expect(html).not.toContain(fortune.action)
    expect(html).not.toContain(event.letter!.action)
  })
})
