import chapter01 from '../content/chapter01.txt?raw'
import chapter02 from '../content/chapter02.txt?raw'
import chapter03 from '../content/chapter03.txt?raw'

export interface Chapter {
  id: string
  number: string
  title: string
  cover: string
  coverAlt: string
  source: string
}

export type Block = { type: 'p'; text: string } | { type: 'hr' }

const DIVIDERS = new Set(['---', '◆'])

export function parseBlocks(source: string): Block[] {
  return source
    .split(/\n\s*\n/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => (DIVIDERS.has(s) ? { type: 'hr' as const } : { type: 'p' as const, text: s }))
}

export const chapters: Chapter[] = [
  {
    id: '1',
    number: '第一章',
    title: '禁音之国',
    cover: 'images/scenes/chapter-01-cover.webp',
    coverAlt: '第一章封面：沉寂的宫殿与箜篌',
    source: chapter01,
  },
  {
    id: '2',
    number: '第二章',
    title: '无声之城',
    cover: 'images/scenes/ruyi-workshop.webp',
    coverAlt: '第二章封面：如意坊的青灯与信笺',
    source: chapter02,
  },
  {
    id: '3',
    number: '第三章',
    title: '摘星台的琴',
    cover: 'images/scenes/tingyu-palace.webp',
    coverAlt: '第三章封面：窗前的琴与落枫',
    source: chapter03,
  },
]

export const findChapter = (id: string | undefined) => chapters.find((c) => c.id === id)
