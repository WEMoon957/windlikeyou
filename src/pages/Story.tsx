import { memo, useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { Link, useParams } from 'react-router-dom'
import { chapters, findChapter, parseBlocks } from '../data/chapters'
import { asset, assetSrcSet } from '../lib/asset'
import { safeGetItem, safeSetItem } from '../lib/storage'
import { readProgress, readingPercent } from '../lib/readingProgress'
import { useReadingPosition } from '../lib/useReadingPosition'
import NotFound from './NotFound'

const FONT_SIZES = [16, 18, 20, 22, 24]
const PREF_KEY = 'qf-rk:reader-pref'

interface Pref {
  size: number
  night: boolean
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

// 滚动只更新工具栏进度，避免每帧重新拆分并渲染数百段正文。
const ChapterText = memo(function ChapterText({ blocks }: { blocks: ReturnType<typeof parseBlocks> }) {
  return blocks.map((b, i) =>
    b.type === 'hr' ? (
      <div className="reader-hr" key={i} aria-hidden="true">
        <span>◆</span>
      </div>
    ) : (
      <p key={i}>
        <RichText text={b.text} />
      </p>
    ),
  )
})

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
  const fontSize = FONT_SIZES[pref.size] ?? FONT_SIZES[1]
  const { panel, toolbar, progress, notice } = useReadingPosition(chapter.id, fontSize)
  const toc = useRef<HTMLDialogElement>(null)
  const [tocRatios, setTocRatios] = useState<Record<string, number>>({})

  function openContents() {
    setTocRatios(Object.fromEntries(chapters.map((c) => [c.id, readProgress(c.id)?.ratio ?? 0])))
    toc.current?.showModal()
  }

  useEffect(() => {
    // 存储不可用（隐私模式/配额满）时静默降级，不能让异常冒泡导致白屏
    safeSetItem(PREF_KEY, JSON.stringify(pref))
  }, [pref])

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

      <div ref={toolbar} className="reader-tools" role="toolbar" aria-label="阅读设置">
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
        <button className="tool-btn" aria-haspopup="dialog" onClick={openContents}>
          目录
        </button>
        <span className="reader-percent">{readingPercent(progress)}%</span>
      </div>

      <dialog ref={toc} className="reader-toc" aria-labelledby="reader-toc-title">
        <header>
          <h2 id="reader-toc-title">章节目录</h2>
          <button className="tool-btn" aria-label="关闭目录" onClick={() => toc.current?.close()}>
            关闭
          </button>
        </header>
        <nav aria-label="章节导航">
          <ol>
            {chapters.map((c) => {
              const current = c.id === chapter.id
              const ratio = current ? progress : (tocRatios[c.id] ?? 0)
              return (
                <li key={c.id}>
                  <Link
                    to={`/story/${c.id}`}
                    aria-current={current ? 'page' : undefined}
                    onClick={() => toc.current?.close()}
                  >
                    <span>{c.number}　{c.title}</span>
                    <em>{ratio === 1 ? '已读完' : ratio ? `已读 ${readingPercent(ratio)}%` : '未读'}</em>
                    <i aria-hidden="true" style={{ width: `${ratio * 100}%` }} />
                  </Link>
                </li>
              )
            })}
          </ol>
        </nav>
        <button
          className="reader-restart"
          onClick={() => {
            toc.current?.close()
            window.scrollTo({ top: 0, behavior: 'instant' })
          }}
        >
          从本章开头重读
        </button>
      </dialog>

      <article ref={panel} className="reader-panel">
        <h2 className="reader-chapter">
          {chapter.number}　{chapter.title}
        </h2>

        <ChapterText blocks={blocks} />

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
          <button className="reader-nav-item" aria-haspopup="dialog" onClick={openContents}>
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

      {notice && <p className="toast" role="status">{notice}</p>}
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
