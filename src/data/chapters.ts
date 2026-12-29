import chapter01 from '../content/chapter01.txt?raw'
import chapter02 from '../content/chapter02.txt?raw'
import chapter03 from '../content/chapter03.txt?raw'
import chapter04 from '../content/chapter04.txt?raw'
import chapter05 from '../content/chapter05.txt?raw'
import chapter06 from '../content/chapter06.txt?raw'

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

// 新增原稿保留章名与完结标记，阅读器已有独立标题和章末导航，避免重复显示。
function readableSource(source: string, number: string, title: string): string {
  const lines = source.trim().split(/\r?\n/)
  if (lines[0] === `${number}：${title}`) lines.shift()
  if (lines[lines.length - 1] === `${number}·完`) lines.pop()
  return lines.join('\n').trim()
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
  {
    id: '4',
    number: '第四章',
    title: '琴声之后',
    cover: 'game-assets/illustrations/ill-stone-gate-open.webp',
    coverAlt: '第四章封面：禁地中的石门',
    source: readableSource(chapter04, '第四章', '琴声之后'),
  },
  {
    id: '5',
    number: '第五章',
    title: '枫影归途',
    cover: 'images/scenes/ruyi-workshop.webp',
    coverAlt: '第五章封面：如意坊的灯火与信笺',
    source: readableSource(chapter05, '第五章', '枫影归途'),
  },
  {
    id: '6',
    number: '第六章',
    title: '金笼里的密信',
    cover: 'images/characters/mi-linna.webp',
    coverAlt: '第六章封面：王后芈琳娜',
    source: readableSource(chapter06, '第六章', '金笼里的密信'),
  },
]

export const findChapter = (id: string | undefined) => chapters.find((c) => c.id === id)
