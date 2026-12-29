import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { chapters, findChapter, parseBlocks } from '../chapters'

describe('小说阅读目录', () => {
  it('第一至第六章顺序连续且路由 ID 唯一', () => {
    expect(chapters.map(({ id, title }) => [id, title])).toEqual([
      ['1', '禁音之国'],
      ['2', '无声之城'],
      ['3', '摘星台的琴'],
      ['4', '琴声之后'],
      ['5', '枫影归途'],
      ['6', '金笼里的密信'],
    ])
    for (const chapter of chapters) expect(findChapter(chapter.id)).toBe(chapter)
    expect(findChapter('7')).toBeUndefined()
  })

  it('新增章节有真实正文和可用封面，不重复显示章名与章末标记', () => {
    for (const chapter of chapters.slice(3)) {
      const blocks = parseBlocks(chapter.source)
      expect(blocks.length).toBeGreaterThan(50)
      expect(blocks.some((block) => block.type === 'hr')).toBe(true)
      expect(chapter.source.startsWith(chapter.number + '：')).toBe(false)
      expect(chapter.source.endsWith(chapter.number + '·完')).toBe(false)
      expect(existsSync(resolve('public', chapter.cover))).toBe(true)
    }
  })

  it('第四章内门重新沉寂与第五章开篇衔接，第六章保留芈琳娜的真实任务', () => {
    expect(findChapter('4')?.source).toContain('石门重新归于沉寂')
    expect(findChapter('5')?.source.startsWith('石门重新归于沉寂')).toBe(true)
    expect(findChapter('6')?.source).toContain('找到那件东西')
  })
})
