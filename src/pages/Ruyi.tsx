import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { asset } from '../lib/asset'
import { hasLetterPrefill, resolveLetterPrefill } from '../lib/letterPrefill'
import type { LetterDraft } from '../lib/letterPrefill'
import { safeGetItem, safeSetItem } from '../lib/storage'

const RECIPIENTS = ['若葵', '李俊颖', '萧如玉', '芈琳娜', '李烨', '烈', '苍', '玄霄']
const STORE_KEY = 'qf-rk:letters'

interface Letter {
  id: string
  to: string
  title: string
  body: string
  from: string
  date: string
}

const today = () => {
  const d = new Date()
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`
}

/** 单条信件的结构校验：缺字段会让预览出现 undefined，受控输入退化为非受控 */
const isLetter = (v: unknown): v is Letter => {
  if (!v || typeof v !== 'object') return false
  const l = v as Record<string, unknown>
  return (
    typeof l.id === 'string' &&
    typeof l.to === 'string' &&
    typeof l.title === 'string' &&
    typeof l.body === 'string' &&
    typeof l.from === 'string' &&
    typeof l.date === 'string'
  )
}

function loadLetters(): Letter[] {
  try {
    const v: unknown = JSON.parse(safeGetItem(STORE_KEY) || '[]')
    return Array.isArray(v) ? v.filter(isLetter) : []
  } catch {
    return []
  }
}

/** 信件 id：Date.now() 在同一毫秒会重复，导致 React 重复 key 且删除会一次删掉两封 */
const newLetterId = (): string => {
  const c = globalThis.crypto
  if (c && typeof c.randomUUID === 'function') return c.randomUUID()
  return `l-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function letterText(l: Letter) {
  return [
    '【如意坊 · 传信】',
    `致：${l.to}`,
    `标题：${l.title}`,
    '',
    l.body,
    '',
    `—— ${l.from || '无名氏'}　顿首`,
    `枫国 · ${l.date}`,
  ].join('\n')
}

export default function Ruyi() {
  const [params] = useSearchParams()
  const [form, setForm] = useState<LetterDraft>({ to: RECIPIENTS[0], title: '', body: '' })
  const [from, setFrom] = useState('')
  const [sealed, setSealed] = useState(false)
  const [letters, setLetters] = useState<Letter[]>(loadLetters)
  const [notice, setNotice] = useState('')

  // 支持从活动页带参进入：?to=&title=&body=
  // 规则见 lib/letterPrefill：玩家已经写下的内容一律不覆盖
  useEffect(() => {
    const prefill = {
      to: params.get('to'),
      title: params.get('title'),
      body: params.get('body'),
    }
    if (!hasLetterPrefill(prefill)) return
    const result = resolveLetterPrefill(form, prefill, RECIPIENTS, RECIPIENTS[0])
    if (result.applied.to || result.applied.title || result.applied.body) {
      setForm(result.draft)
    }
    if (result.applied.body) setSealed(true)
    // 只在带参进入时执行一次：玩家之后清空信笺不会被重新填回
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params])

  useEffect(() => {
    // 存储不可用（隐私模式/配额满）时静默降级，不能让异常冒泡导致白屏
    if (!safeSetItem(STORE_KEY, JSON.stringify(letters))) {
      setNotice('浏览器拒绝写入本地存储，信件无法保存')
    }
  }, [letters])

  useEffect(() => {
    if (!notice) return
    const id = window.setTimeout(() => setNotice(''), 2400)
    return () => window.clearTimeout(id)
  }, [notice])

  const draft: Letter = useMemo(
    () => ({
      id: '',
      to: form.to,
      title: form.title.trim(),
      body: form.body.trim(),
      from: from.trim(),
      date: today(),
    }),
    [form, from],
  )

  const valid = draft.title.length > 0 && draft.body.length > 0

  const generate = () => {
    if (!valid) {
      setNotice('请先写下标题与正文')
      return
    }
    setSealed(true)
    setNotice('信已写好，可以保存或复制')
  }

  const save = () => {
    if (!valid) {
      setNotice('请先写下标题与正文')
      return
    }
    setLetters((prev) => [{ ...draft, id: newLetterId() }, ...prev])
    setNotice('已保存到本地')
  }

  const copy = async (l: Letter) => {
    const text = letterText(l)
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      const ta = document.createElement('textarea')
      ta.value = text
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      document.body.removeChild(ta)
    }
    setNotice('已复制到剪贴板')
  }

  const remove = (id: string) => {
    setLetters((prev) => prev.filter((l) => l.id !== id))
    setNotice('已删除')
  }

  const open = (l: Letter) => {
    setForm({ to: l.to, title: l.title, body: l.body })
    setFrom(l.from)
    setSealed(true)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const reset = () => {
    setForm((prev) => ({ ...prev, title: '', body: '' }))
    setFrom('')
    setSealed(false)
    setNotice('信笺已清空')
  }

  const bodyLines = draft.body ? draft.body.split(/\n+/).filter(Boolean) : []

  return (
    <div className="page">
      <header className="page-head">
        <p className="page-kicker">如意坊</p>
        <h1 className="page-title">写信</h1>
        <div className="divider" aria-hidden="true">
          <span>◆</span>
        </div>
        <p className="page-desc">
          有人想见，有人想说，有人想道歉，便由她替他们递个话。至于最后能不能和好，她管不了，也不想管。
        </p>
      </header>

      <figure className="banner">
        <img src={asset('images/scenes/ruyi-workshop.webp')} alt="如意坊书房：青灯、信笺与窗外的红枫" />
      </figure>

      <div className="ruyi-grid">
        <form className="form" onSubmit={(e) => e.preventDefault()}>
          <div className="field">
            <label htmlFor="letter-to">收信对象</label>
            <select
              id="letter-to"
              value={form.to}
              onChange={(e) => setForm((prev) => ({ ...prev, to: e.target.value }))}
            >
              {RECIPIENTS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="letter-title">标题</label>
            <input
              id="letter-title"
              type="text"
              maxLength={40}
              placeholder="例：给母后的信"
              value={form.title}
              onChange={(e) => {
                setForm((prev) => ({ ...prev, title: e.target.value }))
                setSealed(false)
              }}
            />
          </div>

          <div className="field">
            <label htmlFor="letter-body">正文</label>
            <textarea
              id="letter-body"
              placeholder="有些心意，写下来，才送得到。"
              value={form.body}
              onChange={(e) => {
                setForm((prev) => ({ ...prev, body: e.target.value }))
                setSealed(false)
              }}
            />
          </div>

          <div className="field">
            <label htmlFor="letter-from">落款</label>
            <input
              id="letter-from"
              type="text"
              maxLength={20}
              placeholder="无名氏"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </div>

          <div className="btn-row">
            <button type="button" className="btn btn-primary" onClick={generate}>
              生成信件
            </button>
            <button type="button" className="btn" onClick={save}>
              保存到本地
            </button>
            <button type="button" className="btn" onClick={() => copy(draft)} disabled={!valid}>
              复制全文
            </button>
            <button type="button" className="btn" onClick={reset}>
              清空
            </button>
          </div>
        </form>

        <section className={`letter${sealed ? ' sealed' : ''}`} aria-label="信笺预览">
          <p className="letter-to">致　{draft.to}</p>
          <h2 className="letter-title">{draft.title || '（未写标题）'}</h2>
          <div className="letter-body">
            {bodyLines.length > 0 ? (
              bodyLines.map((line, i) => <p key={i}>{line}</p>)
            ) : (
              <p className="letter-empty">（信笺还是空的。）</p>
            )}
          </div>
          <p className="letter-sign">{draft.from || '无名氏'}　顿首</p>
          <p className="letter-date">枫国 · {draft.date}</p>
          <span className="letter-seal" aria-hidden="true">
            如意坊
          </span>
        </section>
      </div>

      <section className="saved">
        <h2 className="saved-title">已保存的信件（{letters.length}）</h2>
        {letters.length === 0 ? (
          <p className="saved-empty">还没有保存的信件。写好一封后点击「保存到本地」，信件会留在这台设备上。</p>
        ) : (
          <ul className="saved-list">
            {letters.map((l) => (
              <li key={l.id} className="saved-item">
                <div className="saved-main">
                  <p className="saved-head">
                    致 {l.to} · <span>{l.date}</span>
                  </p>
                  <p className="saved-title">{l.title}</p>
                  <p className="saved-body">{l.body}</p>
                </div>
                <div className="saved-actions">
                  <button className="btn btn-sm" onClick={() => open(l)}>
                    查看
                  </button>
                  <button className="btn btn-sm" onClick={() => copy(l)}>
                    复制
                  </button>
                  <button className="btn btn-sm danger" onClick={() => remove(l.id)}>
                    删除
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {notice && <p className="toast">{notice}</p>}
    </div>
  )
}
