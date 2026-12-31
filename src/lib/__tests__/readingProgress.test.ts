import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { chapters } from '../../data/chapters'
import { readingPercent, readingSuggestion, readProgress, saveProgress } from '../readingProgress'

const entries = new Map<string, string>()
const key = (id: string) => 'qf-rk:reader-progress:' + id

beforeEach(() => {
  entries.clear()
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (name: string) => entries.get(name) ?? null,
      setItem: (name: string, value: string) => entries.set(name, value),
    },
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('小说阅读记录', () => {
  it('保存段落位置，按实际阅读时间续读，忽略未开始章节和游戏存档', () => {
    vi.spyOn(Date, 'now').mockReturnValueOnce(100).mockReturnValueOnce(200).mockReturnValueOnce(300)
    entries.set('qf-game:reader-progress:5', '{"ratio":0.9,"updatedAt":900}')
    expect(readingSuggestion()).toBeNull()
    saveProgress('4', { ratio: 0.7 })
    const position = { ratio: 0.3, paragraph: 123, offset: 0.45 }
    saveProgress('2', position)
    saveProgress('3', { ratio: 0 })
    expect(readProgress('2')).toEqual({ ...position, updatedAt: 200 })
    expect(readingSuggestion()).toEqual({ chapter: chapters[1], ratio: 0.3, next: false })
  })

  it('兼容旧版百分比，缺少时间时选靠后的章节，优先使用新记录', () => {
    entries.set(key('2'), '{"ratio":0.7,"y":3000}')
    entries.set(key('4'), '{"ratio":0.2,"y":1000}')
    expect(readingSuggestion()).toEqual({ chapter: chapters[3], ratio: 0.2, next: false })
    saveProgress('1', { ratio: 0.5 })
    expect(readingSuggestion()?.chapter.id).toBe('1')
  })

  it('本章读完后推荐下一章，并保留下一章原有进度', () => {
    entries.set(key('2'), '{"ratio":0.2}')
    saveProgress('1', { ratio: 1 })
    expect(readingSuggestion()).toEqual({ chapter: chapters[1], ratio: 0.2, next: true })
    saveProgress('3', { ratio: 1 })
    expect(readingSuggestion()).toEqual({ chapter: chapters[3], ratio: 0, next: true })
  })

  it('下一章已读完或已到最后一章时仍可回看章末', () => {
    entries.set(key('2'), '{"ratio":1}')
    saveProgress('1', { ratio: 1 })
    expect(readingSuggestion()).toEqual({ chapter: chapters[0], ratio: 1, next: false })
    const last = chapters[chapters.length - 1]
    saveProgress(last.id, { ratio: 1 })
    expect(readingSuggestion()).toEqual({ chapter: last, ratio: 1, next: false })
  })

  it('段落数据无效时降级为按百分比恢复', () => {
    entries.set(key('1'), '{"ratio":0.4,"paragraph":-1,"offset":4,"updatedAt":"bad"}')
    expect(readProgress('1')).toEqual({ ratio: 0.4, updatedAt: 0 })
  })

  it.each(['{', 'null', '{"ratio":"1"}', '{"ratio":-1}', '{"ratio":1.1}'])('忽略异常数据 %s', (raw) => {
    entries.set(key('1'), raw)
    expect(readProgress('1')).toBeNull()
    expect(readingSuggestion()).toBeNull()
  })

  it('存储被禁用时读写均安全降级', () => {
    vi.stubGlobal('window', { get localStorage() { throw new Error('denied') } })
    expect(readingSuggestion()).toBeNull()
    expect(saveProgress('1', { ratio: 0.3 })).toBe(false)
  })

  it('只有真正到达页首或页尾才显示 0% 或 100%', () => {
    expect([0, 0.001, 0.456, 0.999, 1].map(readingPercent)).toEqual([0, 1, 46, 99, 100])
  })
})
