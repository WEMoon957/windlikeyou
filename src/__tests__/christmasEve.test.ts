/**
 * 平安夜 · 枫灯寄愿：日期判定、点灯、祝签、心愿、如意坊预填与冬至共存。
 *
 * 覆盖清单（对应任务要求的 1–15、18）：日期/非日期/跨年/本地时区、点灯每天一次、
 * 祝签密封与每日唯一、心愿增删改、如意坊预填与不覆盖草稿、与冬至共存、旧冬至记录兼容、
 * 活动结束后记录保留。页面显示（PC / 手机端）在 eventView.test.tsx。
 */
import { describe, expect, it } from 'vitest'
import { festivalEvents, festivalKindOf } from '../data/events'
import type { FestivalEvent } from '../data/events'
import { ongoingEvents, selectPromoEvent } from '../lib/eventPromo'
import {
  addWish,
  drawFortune,
  eventSlotKey,
  fortuneView,
  hasEventRecords,
  lightLantern,
  readFortuneEntries,
  readLegacyDraws,
  readLightEntries,
  readWishes,
  removeWish,
  seedForDate,
  updateWish,
  writeFortuneEntries,
  writeLegacyDraws,
  writeLightEntries,
  writeWishes,
} from '../lib/eventPlay'
import type { KeyValueStore } from '../lib/eventPlay'
import { isWithinWindow, toLocalDateKey, windowStatus } from '../lib/festival'
import { resolveLetterPrefill } from '../lib/letterPrefill'

const EVENT_ID = 'christmas-eve-maple-lantern'
const DONGZHI_ID = 'dongzhi'
const DONGZHI_KEY = 'qf-rk:event:dongzhi'

const event = festivalEvents.find((e) => e.id === EVENT_ID) as FestivalEvent
const lantern = event.lantern!
const fortune = event.fortune!
const wish = event.wish!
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

/** 临时切换进程时区：Node 在运行时修改 process.env.TZ 会立即作用于之后的 new Date() */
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
    expect(festivalKindOf(event)).toBe('seasonal_festival')
    // 二十四节气没有被改动：数据里仍然只有冬至一项节气活动
    const solarTerms = festivalEvents.filter((e) => festivalKindOf(e) === 'solar_term')
    expect(solarTerms.map((e) => e.id)).toEqual([DONGZHI_ID])
  })

  it('窗口就是 12 月 24 日当天', () => {
    expect(event.window).toEqual({ from: '12-24', to: '12-24' })
  })

  it('主视觉、祝福与玩法齐备', () => {
    expect(event.image).toBe('images/events/christmas-eve-hero.webp')
    expect(event.blessing).toBe('愿今夜灯火长明，所念之人皆得平安。')
    expect(event.name).toBe('平安夜')
    expect(event.title).toBe('枫灯寄愿')
    expect(lantern.blessings.length).toBeGreaterThanOrEqual(5)
    expect(fortune.draws.length).toBeGreaterThanOrEqual(5)
    expect(wish.maxLength).toBeGreaterThan(0)
    expect(event.letter?.prefill.title).toBe('平安夜的祝愿')
  })
})

describe('1 · 平安夜日期判断', () => {
  it('12 月 24 日是平安夜', () => {
    expect(windowStatus(d(2026, 12, 24), event.window.from, event.window.to)).toBe('ongoing')
    expect(isWithinWindow(d(2026, 12, 24), event.window.from, event.window.to)).toBe(true)
  })

  it('当天任何时刻都算当天', () => {
    expect(windowStatus(d(2026, 12, 24, 0, 0), event.window.from, event.window.to)).toBe('ongoing')
    expect(windowStatus(d(2026, 12, 24, 23, 59), event.window.from, event.window.to)).toBe('ongoing')
  })
})

describe('2 · 非平安夜日期判断', () => {
  it('12 月 23 日不会提前误判为平安夜', () => {
    expect(windowStatus(d(2026, 12, 23), event.window.from, event.window.to)).toBe('upcoming')
    expect(isWithinWindow(d(2026, 12, 23), event.window.from, event.window.to)).toBe(false)
  })

  it('12 月 25 日不再显示为当日活动', () => {
    expect(windowStatus(d(2026, 12, 25), event.window.from, event.window.to)).toBe('ended')
    expect(isWithinWindow(d(2026, 12, 25), event.window.from, event.window.to)).toBe(false)
  })
})

describe('3 · 跨年判断', () => {
  it('跨年前后都不算平安夜', () => {
    expect(windowStatus(d(2026, 12, 31), event.window.from, event.window.to)).toBe('ended')
    expect(windowStatus(d(2027, 1, 1), event.window.from, event.window.to)).not.toBe('ongoing')
    expect(windowStatus(d(2027, 12, 24), event.window.from, event.window.to)).toBe('ongoing')
  })

  it('跨年窗口（12-20 → 01-05）的三态正确', () => {
    expect(windowStatus(d(2027, 1, 3), '12-20', '01-05')).toBe('ongoing')
    expect(windowStatus(d(2026, 12, 28), '12-20', '01-05')).toBe('ongoing')
    expect(windowStatus(d(2027, 1, 10), '12-20', '01-05')).toBe('upcoming')
  })
})

describe('4 · 本地时区判断', () => {
  it('东八区：UTC 还是 23 日，本地已是 24 日 → 算平安夜', () => {
    withTz('Asia/Shanghai', () => {
      const t = new Date('2026-12-23T16:30:00Z')
      expect(t.toISOString().slice(0, 10)).toBe('2026-12-23') // UTC 日期是 23 日
      expect(toLocalDateKey(t)).toBe('2026-12-24')
      expect(windowStatus(t, event.window.from, event.window.to)).toBe('ongoing')
    })
  })

  it('西五区：UTC 已是 24 日，本地还是 23 日 → 不算平安夜', () => {
    withTz('America/New_York', () => {
      const t = new Date('2026-12-24T02:00:00Z')
      expect(t.toISOString().slice(0, 10)).toBe('2026-12-24') // UTC 日期是 24 日
      expect(toLocalDateKey(t)).toBe('2026-12-23')
      expect(windowStatus(t, event.window.from, event.window.to)).toBe('upcoming')
      expect(isWithinWindow(t, event.window.from, event.window.to)).toBe(false)
    })
  })
})

describe('5 · 点灯每天一次', () => {
  const now = d(2026, 12, 24, 20, 0)

  it('第一次点击生成一条正式记录', () => {
    const result = lightLantern([], '2026-12-24', lantern.blessings.length, now)
    expect(result.alreadyLit).toBe(false)
    expect(result.entries).toHaveLength(1)
    expect(result.entry?.date).toBe('2026-12-24')
    expect(result.entry!.blessing).toBeGreaterThanOrEqual(0)
    expect(result.entry!.blessing).toBeLessThan(lantern.blessings.length)
  })

  it('同一天重复点击不再产生记录', () => {
    const first = lightLantern([], '2026-12-24', lantern.blessings.length, now)
    const second = lightLantern(first.entries, '2026-12-24', lantern.blessings.length, d(2026, 12, 24, 23, 30))
    expect(second.alreadyLit).toBe(true)
    expect(second.entries).toHaveLength(1)
    expect(second.entry).toEqual(first.entry)
  })

  it('换一天可以再点一盏', () => {
    const first = lightLantern([], '2026-12-24', lantern.blessings.length, now)
    const next = lightLantern(first.entries, '2026-12-25', lantern.blessings.length, d(2026, 12, 25, 9, 0))
    expect(next.alreadyLit).toBe(false)
    expect(next.entries).toHaveLength(2)
  })

  it('写入自己的键，不碰冬至', () => {
    const store = memoryStore()
    const result = lightLantern([], '2026-12-24', lantern.blessings.length, now)
    expect(writeLightEntries(store, EVENT_ID, result.entries)).toBe(true)
    expect([...store.data.keys()]).toEqual([eventSlotKey(EVENT_ID, 'light')])
    expect(readLightEntries(store, EVENT_ID)).toHaveLength(1)
  })
})

describe('6–8 · 平安祝签', () => {
  const now = d(2026, 12, 24, 20, 0)

  it('抽取前是密封的：拿不到任何签文', () => {
    expect(fortuneView([], '2026-12-24')).toEqual({ state: 'sealed', entry: null })
  })

  it('抽取后按记录显示当天结果', () => {
    const result = drawFortune([], '2026-12-24', fortune.draws.length, now)
    const view = fortuneView(result.entries, '2026-12-24')
    expect(view.state).toBe('revealed')
    expect(view.entry?.index).toBe(result.entry?.index)
    expect(fortune.draws[view.entry!.index]).toBeDefined()
  })

  it('每个自然日最多抽一次', () => {
    const first = drawFortune([], '2026-12-24', fortune.draws.length, now)
    const second = drawFortune(first.entries, '2026-12-24', fortune.draws.length, d(2026, 12, 24, 22, 0))
    expect(second.alreadyDrawn).toBe(true)
    expect(second.entries).toHaveLength(1)
    expect(second.entry).toEqual(first.entry)
  })

  it('隔天可以再抽一支，且下标始终落在签池内', () => {
    let entries = drawFortune([], '2026-12-24', fortune.draws.length, now).entries
    entries = drawFortune(entries, '2026-12-25', fortune.draws.length, d(2026, 12, 25, 9, 0)).entries
    expect(entries).toHaveLength(2)
    for (const entry of entries) {
      expect(entry.index).toBeGreaterThanOrEqual(0)
      expect(entry.index).toBeLessThan(fortune.draws.length)
    }
  })

  it('同一个日期的种子稳定（当天结果可复现）', () => {
    expect(seedForDate('2026-12-24')).toBe(seedForDate('2026-12-24'))
    expect(seedForDate('2026-12-24')).not.toBe(seedForDate('2026-12-25'))
  })

  it('祝签写入自己的键，不复用冬至抽签键', () => {
    const store = memoryStore({ [DONGZHI_KEY]: JSON.stringify({ drawn: [0], lastDate: '2026-12-21' }) })
    const result = drawFortune([], '2026-12-24', fortune.draws.length, now)
    writeFortuneEntries(store, EVENT_ID, result.entries)
    expect(store.writes).toEqual([eventSlotKey(EVENT_ID, 'fortune')])
    expect(store.data.get(DONGZHI_KEY)).toBe(JSON.stringify({ drawn: [0], lastDate: '2026-12-21' }))
    expect(readFortuneEntries(store, EVENT_ID)).toHaveLength(1)
  })
})

describe('9–11 · 今夜心愿', () => {
  const now = d(2026, 12, 24, 20, 0)

  it('保存：写入后能读回', () => {
    const store = memoryStore()
    const items = addWish([], '愿家人平安', now, wish.maxLength)
    expect(items).toHaveLength(1)
    expect(items[0].text).toBe('愿家人平安')
    writeWishes(store, EVENT_ID, items)
    expect(readWishes(store, EVENT_ID)).toEqual(items)
  })

  it('空文本不会生成心愿', () => {
    expect(addWish([], '   ', now, wish.maxLength)).toEqual([])
  })

  it('超长文本按上限截断', () => {
    const items = addWish([], '愿'.repeat(wish.maxLength + 20), now, wish.maxLength)
    expect(items[0].text).toHaveLength(wish.maxLength)
  })

  it('编辑：改文本不改 id，空文本不改', () => {
    const items = addWish([], '愿家人平安', now, wish.maxLength)
    const edited = updateWish(items, items[0].id, '愿朋友也平安', d(2026, 12, 24, 21, 0), wish.maxLength)
    expect(edited[0].id).toBe(items[0].id)
    expect(edited[0].text).toBe('愿朋友也平安')
    expect(edited[0].createdAt).toBe(items[0].createdAt)
    expect(edited[0].updatedAt).not.toBe(items[0].updatedAt)
    expect(updateWish(items, items[0].id, '   ', now, wish.maxLength)).toEqual(items)
    expect(updateWish(items, '不存在的 id', '随便', now, wish.maxLength)).toEqual(items)
  })

  it('删除：只删掉指定的那一条', () => {
    const first = addWish([], '第一条', now, wish.maxLength)
    const two = addWish(first, '第二条', now, wish.maxLength)
    const rest = removeWish(two, two[0].id)
    expect(rest).toHaveLength(1)
    expect(rest[0].text).toBe('第一条')
  })

  it('心愿只写自己的键，不上传、不进游戏存档', () => {
    const store = memoryStore()
    const items = addWish([], '愿家人平安', now, wish.maxLength)
    writeWishes(store, EVENT_ID, items)
    expect(store.writes).toEqual([eventSlotKey(EVENT_ID, 'wish')])
    expect([...store.data.keys()].some((k) => k.startsWith('qf-game'))).toBe(false)
    expect([...store.data.keys()].some((k) => k === DONGZHI_KEY)).toBe(false)
  })
})

describe('12–13 · 如意坊预填', () => {
  const prefill = event.letter!.prefill

  it('空草稿会被预填主题与正文', () => {
    const result = resolveLetterPrefill(
      { to: '若葵', title: '', body: '' },
      { title: prefill.title, body: prefill.body },
      RECIPIENTS,
      '若葵',
    )
    expect(result.draft.title).toBe('平安夜的祝愿')
    expect(result.draft.body).toBe(prefill.body)
    expect(result.applied).toEqual({ to: false, title: true, body: true })
  })

  it('已有草稿绝不覆盖', () => {
    const draft = { to: '李烨', title: '我自己写的标题', body: '我写了一半的信' }
    const result = resolveLetterPrefill(
      draft,
      { to: '若葵', title: prefill.title, body: prefill.body },
      RECIPIENTS,
      '若葵',
    )
    expect(result.draft).toEqual(draft)
    expect(result.applied).toEqual({ to: false, title: false, body: false })
  })

  it('只写了一半的草稿：空着的字段才预填', () => {
    const result = resolveLetterPrefill(
      { to: '若葵', title: '我自己写的标题', body: '' },
      { title: prefill.title, body: prefill.body },
      RECIPIENTS,
      '若葵',
    )
    expect(result.draft.title).toBe('我自己写的标题')
    expect(result.draft.body).toBe(prefill.body)
    expect(result.applied).toEqual({ to: false, title: false, body: true })
  })

  it('收信人只有玩家没选过时才预填，且必须在名单内', () => {
    const untouched = resolveLetterPrefill(
      { to: '若葵', title: '', body: '' },
      { to: '李烨', title: '', body: '' },
      RECIPIENTS,
      '若葵',
    )
    expect(untouched.draft.to).toBe('李烨')

    const chosen = resolveLetterPrefill(
      { to: '苍', title: '', body: '' },
      { to: '李烨', title: '', body: '' },
      RECIPIENTS,
      '若葵',
    )
    expect(chosen.draft.to).toBe('苍')

    const unknown = resolveLetterPrefill(
      { to: '若葵', title: '', body: '' },
      { to: '查无此人', title: '', body: '' },
      RECIPIENTS,
      '若葵',
    )
    expect(unknown.draft.to).toBe('若葵')
  })

  it('平安信不带收信人参数，不会动玩家选好的收信对象', () => {
    const p = new URLSearchParams()
    if (prefill.to) p.set('to', prefill.to)
    p.set('title', prefill.title)
    p.set('body', prefill.body)
    expect(p.has('to')).toBe(false)
    expect(p.get('title')).toBe('平安夜的祝愿')
  })
})

describe('14 · 与冬至活动共存', () => {
  const now = d(2026, 12, 24, 20, 0)

  it('12 月 24 日冬至与平安夜同时在进行', () => {
    const active = ongoingEvents(festivalEvents, now)
    expect(active.map((e) => e.id).sort()).toEqual([DONGZHI_ID, EVENT_ID].sort())
  })

  it('弹窗只弹一个：优先今天就结束的活动', () => {
    const picked = selectPromoEvent(festivalEvents, now, new Set())
    expect(picked?.id).toBe(EVENT_ID)
  })

  it('本次会话弹过一次就不再弹，不会连着打断玩家', () => {
    expect(selectPromoEvent(festivalEvents, now, new Set([EVENT_ID]))).toBeNull()
    expect(selectPromoEvent(festivalEvents, now, new Set([DONGZHI_ID]))).toBeNull()
  })

  it('冬至仍在进行时，平安夜不会抢走冬至的展示', () => {
    const dongzhiDay = d(2026, 12, 20, 20, 0)
    expect(selectPromoEvent(festivalEvents, dongzhiDay, new Set())?.id).toBe(DONGZHI_ID)
  })

  it('窗口外不弹', () => {
    expect(selectPromoEvent(festivalEvents, d(2026, 11, 1), new Set())).toBeNull()
  })
})

describe('15 · 旧冬至记录兼容', () => {
  const legacy = JSON.stringify({ drawn: [0, 3], lastDate: '2026-12-22' })

  it('旧结构的抽签记录照常读出', () => {
    const store = memoryStore({ [DONGZHI_KEY]: legacy })
    expect(readLegacyDraws(store, DONGZHI_ID)).toEqual({ drawn: [0, 3], lastDate: '2026-12-22' })
  })

  it('平安夜的读写不碰冬至的键', () => {
    const store = memoryStore({ [DONGZHI_KEY]: legacy })
    const now = d(2026, 12, 24, 20, 0)
    writeLightEntries(store, EVENT_ID, lightLantern([], '2026-12-24', lantern.blessings.length, now).entries)
    writeFortuneEntries(store, EVENT_ID, drawFortune([], '2026-12-24', fortune.draws.length, now).entries)
    writeWishes(store, EVENT_ID, addWish([], '愿家人平安', now, wish.maxLength))
    expect(store.data.get(DONGZHI_KEY)).toBe(legacy)
    expect(store.writes).not.toContain(DONGZHI_KEY)
  })

  it('写回冬至记录时结构不变', () => {
    const store = memoryStore()
    writeLegacyDraws(store, DONGZHI_ID, { drawn: [1], lastDate: '2026-12-24' })
    expect(JSON.parse(store.data.get(DONGZHI_KEY)!)).toEqual({ drawn: [1], lastDate: '2026-12-24' })
  })

  it('损坏的旧数据不会抛异常', () => {
    const store = memoryStore({ [DONGZHI_KEY]: '不是 JSON' })
    expect(readLegacyDraws(store, DONGZHI_ID)).toEqual({ drawn: [], lastDate: null })
  })

  it('三个槽位的键名与站点前缀一致', () => {
    expect(eventSlotKey(EVENT_ID, 'light')).toBe('qf-rk:event:christmas-eve-maple-lantern:light')
    expect(eventSlotKey(EVENT_ID, 'fortune')).toBe('qf-rk:event:christmas-eve-maple-lantern:fortune')
    expect(eventSlotKey(EVENT_ID, 'wish')).toBe('qf-rk:event:christmas-eve-maple-lantern:wish')
  })
})

describe('18 · 活动结束后的历史记录保留', () => {
  it('活动结束后记录仍然读得到', () => {
    const now = d(2026, 12, 24, 20, 0)
    const store = memoryStore()
    writeLightEntries(store, EVENT_ID, lightLantern([], '2026-12-24', lantern.blessings.length, now).entries)
    writeFortuneEntries(store, EVENT_ID, drawFortune([], '2026-12-24', fortune.draws.length, now).entries)
    writeWishes(store, EVENT_ID, addWish([], '愿家人平安', now, wish.maxLength))

    // 12 月 25 日：活动已结束
    expect(windowStatus(d(2026, 12, 25), event.window.from, event.window.to)).toBe('ended')
    expect(hasEventRecords(store, EVENT_ID)).toBe(true)
    expect(readLightEntries(store, EVENT_ID)).toHaveLength(1)
    expect(readFortuneEntries(store, EVENT_ID)).toHaveLength(1)
    expect(readWishes(store, EVENT_ID)).toHaveLength(1)
  })

  it('没有任何记录时不会被当成有记录', () => {
    expect(hasEventRecords(memoryStore(), EVENT_ID)).toBe(false)
  })
})
