import { useEffect, useMemo, useState } from 'react'
import type { CSSProperties } from 'react'
import { Link, useParams } from 'react-router-dom'
import { chapters, findChapter, parseBlocks } from '../data/chapters'
import { asset, assetSrcSet } from '../lib/asset'
import { safeGetItem, safeSetItem } from '../lib/storage'
import NotFound from './NotFound'

const FONT_SIZES = [16, 18, 20, 22, 24]
const PREF_KEY = 'qf-rk:reader-pref'
const PROGRESS_KEY = 'qf-rk:reader-progress:'

interface Pref {
  size: number
  night: boolean
}

interface Progress {
  ratio: number
  y: number
}

function readPref(): Pref {
  try {
    const v = JSON.parse(safeGetItem(PREF_KEY) || 'null')
    if (v && typeof v.size === 'number' && typeof v.night === 'boolean') {
      // 必须是整数下标：1.5 会让 FONT_SIZES[1.5] 变成 undefined，字号写成 undefinedpx
      const size = Number.isInteger(v.size) ? v.size : Math.round(v.size)
      return { size: Math.min(Math.max(size, 0), FONT_SIZES.length - 1), night: v.night }
    }
  } catch {
    /* 忽略损坏的本地数据 */
  }
  return { size: 1, night: false }
}

function readProgress(id: string): Progress | null {
  try {
    const v = JSON.parse(safeGetItem(PROGRESS_KEY + id) || 'null')
    if (v && typeof v.ratio === 'number') return { ratio: v.ratio, y: Number(v.y) || 0 }
  } catch {
    /* 忽略损坏的本地数据 */
  }
  return null
}

function RichText({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g).filter(Boolean)
  return (
    <>
      {parts.map((part, i) =>
        part.startsWith('**') && part.endsWith('**') ? (
          <strong key={i}>{part.slice(2, -2)}</strong>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </>
  )
}

function StoryReader({ chapterId }: { chapterId?: string }) {
  const chapter = findChapter(chapterId) ?? chapters[0]
  const index = chapters.findIndex((c) => c.id === chapter.id)
  const prev = chapters[index - 1]
  const next = chapters[index + 1]

  const blocks = useMemo(() => parseBlocks(chapter.source), [chapter])
  const paragraphCount = useMemo(() => blocks.filter((b) => b.type === 'p').length, [blocks])
  const charCount = useMemo(
    () => blocks.reduce((n, b) => n + (b.type === 'p' ? b.text.length : 0), 0),
    [blocks],
  )

  const [pref, setPref] = useState<Pref>(readPref)
  const [progress, setProgress] = useState(0)
  const [tocOpen, setTocOpen] = useState(false)
  const [tocRatios, setTocRatios] = useState<Record<string, number>>({})
  const [toast, setToast] = useState('')

  useEffect(() => {
    // 存储不可用（隐私模式/配额满）时静默降级，不能让异常冒泡导致白屏
    safeSetItem(PREF_KEY, JSON.stringify(pref))
  }, [pref])

  useEffect(() => {
    let timer: number | undefined
    const onScroll = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight
      const ratio = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0
      setProgress(ratio)
      if (timer) window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        safeSetItem(PROGRESS_KEY + chapter.id, JSON.stringify({ ratio, y: window.scrollY }))
      }, 400)
    }
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScroll)
      if (timer) window.clearTimeout(timer)
    }
  }, [chapter.id])

  useEffect(() => {
    const saved = readProgress(chapter.id)
    const timer = window.setTimeout(() => {
      if (saved && saved.ratio >= 0.02) {
        const max = document.documentElement.scrollHeight - window.innerHeight
        window.scrollTo(0, Math.round(saved.ratio * max))
        setToast(`已恢复上次阅读进度（${Math.round(saved.ratio * 100)}%）`)
      } else {
        window.scrollTo(0, 0)
      }
    }, 350)
    return () => window.clearTimeout(timer)
  }, [chapter.id])

  useEffect(() => {
    if (!tocOpen) return
    setTocRatios(
      Object.fromEntries(
        chapters.map((c) => [c.id, c.id === chapter.id ? progress : (readProgress(c.id)?.ratio ?? 0)]),
      ),
    )
  }, [tocOpen, chapter.id, progress])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(''), 2600)
    return () => window.clearTimeout(timer)
  }, [toast])

  const fontSize = FONT_SIZES[pref.size] ?? FONT_SIZES[1]

  return (
    <div className={`reader ${pref.night ? 'night' : 'paper'}`} style={{ '--reader-size': `${fontSize}px` } as CSSProperties}>
      <section className="reader-hero">
        <div className="reader-cover">
          <img
            src={asset(chapter.cover)}
            srcSet={assetSrcSet(chapter.cover)}
            sizes="(max-width: 760px) 100vw, 46vw"
            alt={chapter.coverAlt}
            width={1920}
            height={1080}
            decoding="async"
          />
          <div className="reader-cover-overlay">
            <p className="reader-vol">枫国纪事 · {chapter.number}</p>
            <h1 className="reader-title">{chapter.title}</h1>
            <p className="reader-meta">
              共 {paragraphCount} 段 · 约 {charCount} 字
            </p>
          </div>
        </div>
      </section>

      <div className="reader-tools" role="toolbar" aria-label="阅读设置">
        <div className="reader-progress" aria-hidden="true">
          <i style={{ width: `${progress * 100}%` }} />
        </div>
        <button
          className="tool-btn"
          onClick={() => setPref((p) => ({ ...p, size: Math.max(0, p.size - 1) }))}
          disabled={pref.size === 0}
          aria-label="减小字号"
        >
          A−
        </button>
        <span className="reader-size">{fontSize}</span>
        <button
          className="tool-btn"
          onClick={() => setPref((p) => ({ ...p, size: Math.min(FONT_SIZES.length - 1, p.size + 1) }))}
          disabled={pref.size === FONT_SIZES.length - 1}
          aria-label="增大字号"
        >
          A+
        </button>
        <button
          className={`tool-btn${pref.night ? ' active' : ''}`}
          onClick={() => setPref((p) => ({ ...p, night: !p.night }))}
          aria-pressed={pref.night}
        >
          {pref.night ? '夜间 · 开' : '夜间模式'}
        </button>
        <button className={`tool-btn${tocOpen ? ' active' : ''}`} onClick={() => setTocOpen((v) => !v)}>
          目录
        </button>
        <span className="reader-percent">{Math.round(progress * 100)}%</span>
      </div>

      {tocOpen && (
        <nav className="reader-toc" aria-label="章节导航">
          <ol>
            {chapters.map((c) => {
              const ratio = c.id === chapter.id ? progress : (tocRatios[c.id] ?? 0)
              return (
                <li key={c.id} className={c.id === chapter.id ? 'current' : undefined}>
                  <Link to={`/story/${c.id}`} onClick={() => setTocOpen(false)}>
                    {c.number}　{c.title}
                  </Link>
                  <em>{ratio > 0 ? `已读 ${Math.round(ratio * 100)}%` : '未读'}</em>
                </li>
              )
            })}
            <li className="upcoming">
              <span>下一章</span>
              <em>待续</em>
            </li>
          </ol>
        </nav>
      )}

      <article className="reader-panel">
        <h2 className="reader-chapter">
          {chapter.number}　{chapter.title}
        </h2>

        {blocks.map((b, i) =>
          b.type === 'hr' ? (
            <div className="reader-hr" key={i} aria-hidden="true">
              <span>◆</span>
            </div>
          ) : (
            <p key={i}>
              <RichText text={b.text} />
            </p>
          ),
        )}

        <div className="reader-end">
          <p className="reader-end-mark">本章完</p>
          <p className="reader-end-note">{next ? `下一章：${next.number} ${next.title}` : '下一章待续。'}</p>
        </div>

        <nav className="reader-nav" aria-label="章节切换">
          {prev ? (
            <Link className="reader-nav-item" to={`/story/${prev.id}`}>
              ← 上一章 · {prev.title}
            </Link>
          ) : (
            <span className="reader-nav-item disabled">上一章</span>
          )}
          <button className="reader-nav-item" onClick={() => setTocOpen((v) => !v)}>
            目录
          </button>
          {next ? (
            <Link className="reader-nav-item" to={`/story/${next.id}`}>
              下一章 · {next.title} →
            </Link>
          ) : (
            <span className="reader-nav-item disabled">下一章 · 待续</span>
          )}
        </nav>

        <div className="reader-links">
          <Link to="/characters">人物志</Link>
          <Link to="/lore">枫国秘闻</Link>
          <Link to="/ruyi">如意坊</Link>
        </div>
      </article>

      {toast && <p className="toast">{toast}</p>}
    </div>
  )
}

export default function Story() {
  const { id } = useParams()
  if (id !== undefined && !findChapter(id)) {
    return (
      <NotFound
        title="章节不存在"
        note="这篇章节尚未收录，或链接中的章节编号有误。"
        backTo="/story"
        backLabel="返回故事目录"
      />
    )
  }
  return <StoryReader key={id ?? chapters[0].id} chapterId={id} />
}
