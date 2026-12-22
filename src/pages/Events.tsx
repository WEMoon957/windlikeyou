import { useCallback, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { festivalEvents, festivalStorageKey } from '../data/events'
import type { FestivalEvent } from '../data/events'
import { asset } from '../lib/asset'
import { safeGetItem, safeSetItem } from '../lib/storage'
import {
  daysUntilWindow,
  formatWindow,
  isWithinWindow,
  shujiuDay,
  shujiuPeriod,
  toLocalDateKey,
} from '../lib/festival'

interface EventStorage {
  /** 已抽到的签池下标 */
  drawn: number[]
  /** 最近一次抽签的日期 YYYY-MM-DD */
  lastDate: string | null
}

const readStorage = (eventId: string): EventStorage => {
  try {
    const raw = safeGetItem(festivalStorageKey(eventId))
    if (!raw) return { drawn: [], lastDate: null }
    const v = JSON.parse(raw) as Partial<EventStorage>
    const drawn = Array.isArray(v.drawn) ? v.drawn.filter((n): n is number => Number.isInteger(n)) : []
    return { drawn, lastDate: typeof v.lastDate === 'string' ? v.lastDate : null }
  } catch {
    return { drawn: [], lastDate: null }
  }
}

const writeStorage = (eventId: string, data: EventStorage): boolean =>
  safeSetItem(festivalStorageKey(eventId), JSON.stringify(data))

export default function Events() {
  // 页面打开时的当前日期：整个会话内保持稳定，避免渲染中途跨过窗口边界
  const now = useMemo(() => new Date(), [])
  const today = useMemo(() => toLocalDateKey(now), [now])

  const active = useMemo(
    () => festivalEvents.filter((e) => isWithinWindow(now, e.window.from, e.window.to)),
    [now],
  )
  const others = useMemo(
    () => festivalEvents.filter((e) => !isWithinWindow(now, e.window.from, e.window.to)),
    [now],
  )

  return (
    <div className="page">
      <header className="page-head">
        <p className="page-kicker">岁时 · 节日</p>
        <h1 className="page-title">节气</h1>
        <div className="divider" aria-hidden="true">
          <span>◆</span>
        </div>
        <p className="page-desc">
          枫国的节气自冬至起数九。此处陈列岁时的活动，由作者按节气更换，节气一到便自行推门。
        </p>
      </header>

      {active.length === 0 ? (
        <p className="event-empty">眼下没有正在进行的节日。节气一到，这里会自己亮起来。</p>
      ) : (
        active.map((event) => <EventPanel event={event} now={now} today={today} key={event.id} />)
      )}

      {others.length > 0 && (
        <section className="event-others">
          <h2 className="event-section-title">其他节气</h2>
          <ul className="event-list">
            {others.map((event) => {
              const until = daysUntilWindow(now, event.window.from)
              const upcoming = until !== null && until > 0
              return (
                <li className="event-item" key={event.id}>
                  <span className="event-item-name">{event.name}</span>
                  <span className="event-item-window">{formatWindow(event.window.from, event.window.to)}</span>
                  <span className="event-item-status">
                    {upcoming ? `${until} 天后开始` : '已结束'}
                  </span>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      <p className="event-note">
        活动内容由作者维护：新增节日只需在 src/data/events.ts 中加一项，并在 public/images/events/ 放好配图。
      </p>
    </div>
  )
}

function EventPanel({ event, now, today }: { event: FestivalEvent; now: Date; today: string }) {
  const [store, setStore] = useState<EventStorage>(() => readStorage(event.id))

  const day = useMemo(() => (event.solstice ? shujiuDay(now, event.solstice) : 0), [event.solstice, now])
  const period = shujiuPeriod(day)
  // 今日该抽的那一支：由数九第 N 天决定，九支签一一对应一九至九九
  const todayIndex = period > 0 ? period - 1 : -1
  const todayDraw = event.game && todayIndex >= 0 ? event.game.draws[todayIndex] : null
  const drawnToday = store.lastDate === today && todayIndex >= 0 && store.drawn.includes(todayIndex)

  const draw = useCallback(() => {
    if (!event.game || todayIndex < 0) return
    const drawn = store.drawn.includes(todayIndex) ? store.drawn : [...store.drawn, todayIndex]
    const next: EventStorage = { drawn, lastDate: today }
    writeStorage(event.id, next)
    setStore(next)
  }, [event.game, event.id, store.drawn, today, todayIndex])

  const letterHref = useMemo(() => {
    if (!event.letter) return '/ruyi'
    const p = new URLSearchParams()
    if (event.letter.prefill.to) p.set('to', event.letter.prefill.to)
    p.set('title', event.letter.prefill.title)
    p.set('body', event.letter.prefill.body)
    return `/ruyi?${p.toString()}`
  }, [event.letter])

  return (
    <article className="event-panel">
      <figure className="event-hero">
        <img src={asset(event.image)} alt={event.imageAlt} />
        <figcaption className="event-hero-caption">
          {event.name} · {event.title}
        </figcaption>
      </figure>

      <div className="event-hero-body">
        <p className="event-kicker">{event.kicker}</p>
        <h2 className="event-title">
          {event.name} · {event.title}
        </h2>
        <p className="event-window">
          <span className="event-badge">正在进行</span>
          {formatWindow(event.window.from, event.window.to)}
        </p>

        <div className="event-paras">
          {event.paragraphs.map((p, i) => (
            <p key={i}>{p}</p>
          ))}
        </div>

        {event.facts.length > 0 && (
          <dl className="event-facts">
            {event.facts.map((f) => (
              <div className="event-fact" key={f.label}>
                <dt>{f.label}</dt>
                <dd>{f.value}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>

      {event.game && (
        <section className="event-block">
          <h3 className="event-block-title">{event.game.title}</h3>
          <p className="event-block-desc">{event.game.desc}</p>

          {day > 0 ? (
            <p className="event-countdown">
              今日是数九第 <b>{day}</b> 日 · {period > 0 ? `第 ${period} 九` : ''}
            </p>
          ) : (
            <p className="event-countdown">尚未入九，冬至之后才开签。</p>
          )}

          <div className="event-stamps" aria-label="消寒签收集进度">
            {event.game.draws.map((d, i) => (
              <span
                className={`event-stamp${store.drawn.includes(i) ? ' is-drawn' : ''}`}
                key={d.label}
                title={d.label}
              >
                {d.label}
              </span>
            ))}
          </div>

          {todayDraw ? (
            <div className="event-draw">
              <p className="event-draw-label">
                {todayDraw.label} · 今日消寒签
              </p>
              <p className="event-draw-verse">{todayDraw.verse}</p>
              <p className="event-draw-wish">{todayDraw.wish}</p>
            </div>
          ) : null}

          <div className="event-actions">
            <button
              className="btn btn-primary"
              type="button"
              disabled={todayIndex < 0 || drawnToday}
              onClick={draw}
            >
              {drawnToday ? '今日已抽' : event.game.action}
            </button>
            <span className="event-progress">已得 {store.drawn.length} / {event.game.draws.length} 支</span>
          </div>
        </section>
      )}

      {event.letter && (
        <section className="event-block">
          <h3 className="event-block-title">{event.letter.title}</h3>
          <p className="event-block-desc">{event.letter.desc}</p>
          <div className="event-actions">
            <Link className="btn btn-primary" to={letterHref}>
              {event.letter.action}
            </Link>
          </div>
        </section>
      )}
    </article>
  )
}
