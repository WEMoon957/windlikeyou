/** 历史大事件：日期、排序、今日大事件、筛选、相关事件、目录与真实档案完整性 */
import { describe, expect, it } from 'vitest'
import { characters } from '../../data/characters'
import { historicalEvents } from '../../data/historicalEvents'
import {
  HISTORY_CATEGORIES,
  HISTORY_IMPORTANCE_LEVELS,
  historyCategoryLabel,
  historyImportanceLabel,
  historyImportanceRank,
  historyPhaseLabel,
} from '../catalog'
import {
  eventYearOf,
  formatEventDate,
  formatEventMonthDay,
  isValidEventDate,
  parseEventDate,
  toLocalDateKey,
} from '../date'
import {
  categoryOptions,
  filterHistoricalEvents,
  joinParagraphs,
  listEventYears,
  pickTodayEvents,
  publishedEvents,
  resolveRelatedEvents,
  sortHistoricalEvents,
  splitParagraphs,
  toEventSummary,
} from '../selectors'
import type { HistoricalEvent } from '../types'

function makeEvent(overrides: Partial<HistoricalEvent> = {}): HistoricalEvent {
  const id = overrides.id ?? 'evt'
  return {
    id,
    title: `事件 ${id}`,
    eventDate: '2026-01-01',
    category: 'royal',
    importance: 'record',
    summary: '摘要',
    content: '正文第一段\n\n正文第二段',
    historicalSignificance: '意义',
    relatedCharacters: [],
    relatedEventIds: [],
    status: 'published',
    eventStatus: 'occurred',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

describe('事件日期', () => {
  it('合法的 YYYY-MM-DD 被解析为纯分量', () => {
    expect(parseEventDate('2026-12-23')).toEqual({ year: 2026, month: 12, day: 23 })
    expect(parseEventDate('2024-02-29')).toEqual({ year: 2024, month: 2, day: 29 })
    expect(parseEventDate('2026-01-01')).toEqual({ year: 2026, month: 1, day: 1 })
    expect(isValidEventDate('2026-12-23')).toBe(true)
  })

  it('闰年与非法日期一律拒绝', () => {
    expect(isValidEventDate('2026-02-29')).toBe(false)
    expect(parseEventDate('2026-02-29')).toBeNull()
    expect(parseEventDate('2026-04-31')).toBeNull()
    expect(parseEventDate('2026-13-01')).toBeNull()
    expect(parseEventDate('2026-00-10')).toBeNull()
    expect(parseEventDate('2026-12-32')).toBeNull()
    expect(parseEventDate('2026-12-00')).toBeNull()
    expect(parseEventDate('2026-1-1')).toBeNull()
    expect(parseEventDate('2026/12/23')).toBeNull()
    expect(parseEventDate('20261223')).toBeNull()
    expect(parseEventDate('')).toBeNull()
    expect(parseEventDate(' 2026-12-23 ')).toBeNull()
    expect(isValidEventDate('bad')).toBe(false)
  })

  it('格式化输出固定文案，非法输入原样返回', () => {
    expect(formatEventDate('2026-12-23')).toBe('2026年12月23日')
    expect(formatEventDate('2026-01-05')).toBe('2026年1月5日')
    expect(formatEventDate('bad')).toBe('bad')
    expect(formatEventMonthDay('2026-12-23')).toBe('12 月 23 日')
    expect(formatEventMonthDay('2026-01-05')).toBe('1 月 5 日')
    expect(formatEventMonthDay('bad')).toBe('bad')
    expect(eventYearOf('2026-12-23')).toBe(2026)
    expect(eventYearOf('bad')).toBeNull()
  })

  it('日期不经过 new Date 的本地时区换算（纯分量输出）', () => {
    const utcMidnight = new Date('2026-01-01T00:00:00Z')
    // 无论进程处于哪个时区，事件日期都按字符串分量原样输出，不受本地 Date 偏移影响
    expect(formatEventDate('2026-01-01')).toBe('2026年1月1日')
    expect(formatEventMonthDay('2026-01-01')).toBe('1 月 1 日')
    expect(parseEventDate('2026-01-01')).toEqual({ year: 2026, month: 1, day: 1 })
    // UTC 以西时区里，同一瞬间的本地日期会退到 12-31；事件日期仍保持 01-01，证明两者互不沾染
    if (utcMidnight.getDate() !== 1) {
      expect(toLocalDateKey(utcMidnight)).toBe('2025-12-31')
      expect(formatEventDate('2026-01-01')).toBe('2026年1月1日')
    }
  })
})

describe('排序', () => {
  it('日期倒序，同日按级别高者在前，再按 id 升序', () => {
    const events = [
      makeEvent({ id: 'e', eventDate: '2026-12-23', importance: 'unknown_level' }),
      makeEvent({ id: 'd', eventDate: '2026-12-23', importance: 'record' }),
      makeEvent({ id: 'c', eventDate: '2026-12-23', importance: 'court' }),
      makeEvent({ id: 'b', eventDate: '2026-12-23', importance: 'national' }),
      makeEvent({ id: 'a', eventDate: '2026-12-23', importance: 'national_major' }),
      makeEvent({ id: 'z', eventDate: '2026-12-23', importance: 'record' }),
      makeEvent({ id: 'y', eventDate: '2026-12-24', importance: 'record' }),
      makeEvent({ id: 'x', eventDate: '2025-01-01', importance: 'national_major' }),
    ]
    const snapshot = events.map((e) => e.id)
    expect(sortHistoricalEvents(events).map((e) => e.id)).toEqual([
      'y',
      'a',
      'b',
      'c',
      'd',
      'z',
      'e',
      'x',
    ])
    // 不修改原数组
    expect(events.map((e) => e.id)).toEqual(snapshot)
  })

  it('排序级别：national_major > national > court > record > 未知', () => {
    expect(historyImportanceRank('national_major')).toBeGreaterThan(historyImportanceRank('national'))
    expect(historyImportanceRank('national')).toBeGreaterThan(historyImportanceRank('court'))
    expect(historyImportanceRank('court')).toBeGreaterThan(historyImportanceRank('record'))
    expect(historyImportanceRank('record')).toBeGreaterThan(historyImportanceRank('mystery'))
    expect(historyImportanceRank('mystery')).toBe(0)
  })
})

describe('公开列表与摘要', () => {
  it('publishedEvents 过滤草稿并倒序', () => {
    const events = [
      makeEvent({ id: 'old', eventDate: '2025-01-01' }),
      makeEvent({ id: 'draft', eventDate: '2026-12-31', status: 'draft' }),
      makeEvent({ id: 'new', eventDate: '2026-12-23' }),
      makeEvent({ id: 'mid', eventDate: '2026-06-01' }),
    ]
    expect(publishedEvents(events).map((e) => e.id)).toEqual(['new', 'mid', 'old'])
    expect(publishedEvents([])).toEqual([])
  })

  it('toEventSummary 只取摘要字段并拷贝关联人物数组', () => {
    const source = makeEvent({
      id: 'full',
      relatedCharacters: [{ id: 'mi-linna', name: '芈琳娜' }],
      relatedEventIds: ['other'],
      content: '长正文不应出现在摘要里',
    })
    const summary = toEventSummary(source)
    expect(summary.id).toBe('full')
    expect(summary.relatedCharacters).toEqual([{ id: 'mi-linna', name: '芈琳娜' }])
    expect('content' in summary).toBe(false)
    expect('relatedEventIds' in summary).toBe(false)
    expect('historicalSignificance' in summary).toBe(false)
    expect('createdAt' in summary).toBe(false)
    expect('image' in summary).toBe(false)

    // 修改摘要里的数组 / 人物对象不影响原档案
    summary.relatedCharacters.push({ id: 'ghost', name: '幽灵' })
    summary.relatedCharacters[0].name = '被改名'
    expect(source.relatedCharacters).toEqual([{ id: 'mi-linna', name: '芈琳娜' }])
  })

  it('toEventSummary 只在图与替代文本齐全时带上插画字段，题注留给详情', () => {
    const withImage = toEventSummary(
      makeEvent({ id: 'art', image: 'images/history/art.webp', imageAlt: '插画描述', imageCaption: '题注' }),
    )
    expect(withImage.image).toBe('images/history/art.webp')
    expect(withImage.imageAlt).toBe('插画描述')
    expect('imageCaption' in withImage).toBe(false)

    // 有图无替代文本：信息不完整，不随摘要下发
    const noAlt = toEventSummary(makeEvent({ id: 'no-alt', image: 'images/history/art.webp' }))
    expect('image' in noAlt).toBe(false)
    expect('imageAlt' in noAlt).toBe(false)
  })
})

describe('今日大事件', () => {
  const todayEvents = () => [
    makeEvent({ id: 'today-record', eventDate: '2026-12-23', importance: 'record' }),
    makeEvent({ id: 'today-major', eventDate: '2026-12-23', importance: 'national_major' }),
    makeEvent({ id: 'today-draft', eventDate: '2026-12-23', importance: 'national_major', status: 'draft' }),
    makeEvent({ id: 'earlier', eventDate: '2026-12-20', importance: 'national_major' }),
    makeEvent({ id: 'later', eventDate: '2026-12-26', importance: 'national_major' }),
  ]

  it('本地日期 2026-12-23 命中当天已发布事件，并按级别排序', () => {
    const hits = pickTodayEvents(todayEvents(), new Date(2026, 11, 23))
    expect(hits.map((e) => e.id)).toEqual(['today-major', 'today-record'])
  })

  it('当天 23:59:59 仍命中，次日 00:00:00 与前一天 23:59:59 均不命中', () => {
    expect(pickTodayEvents(todayEvents(), new Date(2026, 11, 23, 23, 59, 59)).map((e) => e.id)).toEqual([
      'today-major',
      'today-record',
    ])
    expect(pickTodayEvents(todayEvents(), new Date(2026, 11, 24, 0, 0, 0))).toEqual([])
    expect(pickTodayEvents(todayEvents(), new Date(2026, 11, 22, 23, 59, 59))).toEqual([])
  })

  it('草稿不命中；空数组返回空', () => {
    const onlyDraft = [makeEvent({ id: 'd', eventDate: '2026-12-23', status: 'draft' })]
    expect(pickTodayEvents(onlyDraft, new Date(2026, 11, 23))).toEqual([])
    expect(pickTodayEvents([], new Date(2026, 11, 23))).toEqual([])
  })
})

describe('年份与分类筛选', () => {
  const events = [
    makeEvent({ id: 'a', eventDate: '2024-03-01', category: 'war_peace' }),
    makeEvent({ id: 'b', eventDate: '2026-12-23', category: 'royal' }),
    makeEvent({ id: 'c', eventDate: '2025-07-01', category: 'royal' }),
    makeEvent({ id: 'd', eventDate: '2026-01-01', category: 'culture' }),
    makeEvent({ id: 'e', eventDate: '2024-11-11', category: 'royal' }),
    makeEvent({ id: 'bad', eventDate: 'not-a-date', category: 'royal' }),
  ]

  it('listEventYears 去重并倒序，忽略非法日期', () => {
    expect(listEventYears(events)).toEqual([2026, 2025, 2024])
    expect(listEventYears([])).toEqual([])
  })

  it('按年份 / 分类 / 组合筛选；null 表示不过滤', () => {
    expect(filterHistoricalEvents(events, { year: 2026, category: null }).map((e) => e.id)).toEqual(['b', 'd'])
    expect(filterHistoricalEvents(events, { year: null, category: 'royal' }).map((e) => e.id)).toEqual([
      'b',
      'c',
      'e',
      'bad',
    ])
    expect(filterHistoricalEvents(events, { year: 2024, category: 'royal' }).map((e) => e.id)).toEqual(['e'])
    expect(filterHistoricalEvents(events, { year: null, category: null }).map((e) => e.id)).toEqual([
      'a',
      'b',
      'c',
      'd',
      'e',
      'bad',
    ])
  })

  it('非法年份或无匹配时返回空数组', () => {
    expect(filterHistoricalEvents(events, { year: 1999, category: null })).toEqual([])
    expect(filterHistoricalEvents(events, { year: null, category: 'diplomacy' })).toEqual([])
    expect(filterHistoricalEvents([], { year: null, category: null })).toEqual([])
  })

  it('categoryOptions 始终包含目录八个门类，未登记分类追加在后', () => {
    const empty = categoryOptions([])
    expect(empty).toHaveLength(8)
    expect(empty.map((o) => o.id)).toEqual(HISTORY_CATEGORIES.map((c) => c.id))
    expect(empty.map((o) => o.label)).toEqual(HISTORY_CATEGORIES.map((c) => c.label))
    expect(empty.every((o) => o.count === 0)).toBe(true)

    const options = categoryOptions([
      { category: 'royal' },
      { category: 'royal' },
      { category: 'war_peace' },
      { category: 'myth_legend' },
      { category: 'myth_legend' },
      { category: 'myth_legend' },
      { category: 'other' },
    ])
    expect(options).toHaveLength(10)
    expect(options.slice(0, 8).map((o) => o.id)).toEqual(HISTORY_CATEGORIES.map((c) => c.id))
    expect(options.find((o) => o.id === 'royal')).toEqual({ id: 'royal', label: '皇室大事', count: 2 })
    expect(options.find((o) => o.id === 'war_peace')?.count).toBe(1)
    expect(options.find((o) => o.id === 'culture')?.count).toBe(0)
    // 未登记分类按出现顺序追加在目录之后
    expect(options.slice(8)).toEqual([
      { id: 'myth_legend', label: 'myth_legend', count: 3 },
      { id: 'other', label: 'other', count: 1 },
    ])
  })
})

describe('段落与相关事件', () => {
  it('splitParagraphs 按换行拆段并去掉空白段', () => {
    expect(splitParagraphs('第一段\n\n第二段\n第三段')).toEqual(['第一段', '第二段', '第三段'])
    expect(splitParagraphs('  第一段  \n \n\n  第二段 ')).toEqual(['第一段', '第二段'])
    expect(splitParagraphs('')).toEqual([])
    expect(splitParagraphs('  \n\n ')).toEqual([])
  })

  it('joinParagraphs 合并为单行纯文本', () => {
    expect(joinParagraphs('第一段\n\n第二段')).toBe('第一段 第二段')
    expect(joinParagraphs('单段')).toBe('单段')
    expect(joinParagraphs('')).toBe('')
  })

  it('resolveRelatedEvents 保留声明顺序，过滤草稿/缺失/自身并去重', () => {
    const pool = [
      makeEvent({ id: 'main', title: '主事件', relatedEventIds: ['b', 'draft', 'missing', 'main', 'b', 'c'] }),
      makeEvent({ id: 'b', title: '乙', eventDate: '2026-02-01', category: 'war_peace', importance: 'national' }),
      makeEvent({ id: 'c', title: '丙', eventDate: '2026-03-01', category: 'culture', importance: 'record' }),
      makeEvent({ id: 'draft', title: '草稿不可见', eventDate: '2026-04-01', status: 'draft' }),
    ]
    const main = pool[0]
    const related = resolveRelatedEvents(main, pool)
    expect(related).toEqual([
      { id: 'b', title: '乙', eventDate: '2026-02-01', category: 'war_peace', importance: 'national' },
      { id: 'c', title: '丙', eventDate: '2026-03-01', category: 'culture', importance: 'record' },
    ])
    expect(resolveRelatedEvents(makeEvent({ id: 'none' }), pool)).toEqual([])
  })
})

describe('目录文案', () => {
  it('八个门类文案完整且顺序固定', () => {
    expect(HISTORY_CATEGORIES.map((c) => `${c.id}:${c.label}`)).toEqual([
      'royal:皇室大事',
      'national:国家大事',
      'personage:人物纪事',
      'ceremony:庆典仪式',
      'war_peace:战争与和平',
      'diplomacy:外交事件',
      'culture:文化事件',
      'world:世界纪事',
    ])
  })

  it('分类 / 级别 / 阶段标签：已知返回中文，未知原样回退', () => {
    expect(historyCategoryLabel('royal')).toBe('皇室大事')
    expect(historyCategoryLabel('world')).toBe('世界纪事')
    expect(historyCategoryLabel('unregistered')).toBe('unregistered')

    expect(historyImportanceLabel('national_major')).toBe('国家级重大事件')
    expect(historyImportanceLabel('national')).toBe('国家级事件')
    expect(historyImportanceLabel('court')).toBe('宫廷事件')
    expect(historyImportanceLabel('record')).toBe('一般纪事')
    expect(historyImportanceLabel('legendary')).toBe('legendary')

    expect(historyPhaseLabel('occurred')).toBe('已发生')
    expect(historyPhaseLabel('ongoing')).toBe('持续中')
    expect(historyPhaseLabel('upcoming')).toBe('未发生')
    expect(historyPhaseLabel('unknown_phase')).toBe('unknown_phase')
  })
})

describe('真实档案完整性', () => {
  const categoryIds = new Set(HISTORY_CATEGORIES.map((c) => c.id))
  const importanceIds = new Set(HISTORY_IMPORTANCE_LEVELS.map((l) => l.id))

  it('id 唯一且日期、分类、级别、状态编码合法', () => {
    const ids = historicalEvents.map((e) => e.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(historicalEvents.length).toBeGreaterThan(0)
    for (const event of historicalEvents) {
      expect(isValidEventDate(event.eventDate), `${event.id} 的 eventDate`).toBe(true)
      expect(categoryIds.has(event.category), `${event.id} 的 category`).toBe(true)
      expect(importanceIds.has(event.importance), `${event.id} 的 importance`).toBe(true)
      expect(['draft', 'published']).toContain(event.status)
      expect(['occurred', 'ongoing', 'upcoming']).toContain(event.eventStatus)
    }
  })

  it('必填文本非空', () => {
    for (const event of historicalEvents) {
      for (const field of ['id', 'title', 'summary', 'content', 'historicalSignificance', 'createdAt', 'updatedAt'] as const) {
        expect(event[field].trim().length, `${event.id} 的 ${field}`).toBeGreaterThan(0)
      }
      expect(Array.isArray(event.relatedCharacters)).toBe(true)
      expect(Array.isArray(event.relatedEventIds)).toBe(true)
    }
  })

  it('关联人物都能在人物志中找到且姓名一致；相关事件 id 均存在且非自身', () => {
    const byId = new Map(characters.map((c) => [c.id, c]))
    const eventIds = new Set(historicalEvents.map((e) => e.id))
    for (const event of historicalEvents) {
      for (const person of event.relatedCharacters) {
        const profile = byId.get(person.id)
        expect(profile, `${event.id} 关联人物 ${person.id}`).toBeDefined()
        expect(profile?.name).toBe(person.name)
      }
      for (const relatedId of event.relatedEventIds) {
        expect(eventIds.has(relatedId), `${event.id} 的相关事件 ${relatedId}`).toBe(true)
        expect(relatedId).not.toBe(event.id)
      }
    }
  })

  it('首条事件「芈琳娜乔迁新皇宫」严格匹配任务书', () => {
    const first = historicalEvents[0]
    expect(first.id).toBe('milinna-palace-move')
    expect(first.title).toBe('芈琳娜乔迁新皇宫')
    expect(first.eventDate).toBe('2026-12-23')
    expect(first.category).toBe('royal')
    expect(first.importance).toBe('national_major')
    expect(first.relatedCharacters).toEqual([{ id: 'mi-linna', name: '芈琳娜' }])
    expect(first.image).toBe('images/history/milinna-palace-move.webp')
    expect(first.status).toBe('published')
    expect(first.eventStatus).toBe('occurred')
    expect(first.summary).toContain('芈琳娜正式乔迁新皇宫')
    expect(first.summary).toContain('新的居所与皇室活动中心')
    expect(first.historicalSignificance).toContain('枫国皇室历史中的重要节点')
    expect(first.historicalSignificance).toContain('重要见证')
  })

  it('插画字段：有图必有替代文本，且为站内相对路径；无图不得残留题注', () => {
    for (const event of historicalEvents) {
      if (!event.image) {
        expect(event.imageAlt, `${event.id} 无图却带替代文本`).toBeUndefined()
        expect(event.imageCaption, `${event.id} 无图却带题注`).toBeUndefined()
        continue
      }
      expect(event.image.startsWith('/'), `${event.id} 的插画应为相对路径`).toBe(false)
      expect(/^https?:/i.test(event.image), `${event.id} 的插画不得是外链`).toBe(false)
      expect(event.imageAlt?.trim().length, `${event.id} 的插画缺少替代文本`).toBeGreaterThan(0)
    }
  })

  it('今日大事件在 2026-12-23 命中该条，12-24 起为空', () => {
    const today = pickTodayEvents(historicalEvents, new Date(2026, 11, 23))
    expect(today.map((e) => e.id)).toContain('milinna-palace-move')
    expect(today[0].id).toBe('milinna-palace-move')
    expect(pickTodayEvents(historicalEvents, new Date(2026, 11, 24))).toEqual([])
  })
})
