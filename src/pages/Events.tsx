import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { FESTIVAL_CATEGORY, festivalEvents } from '../data/events'
import type { FestivalEvent } from '../data/events'
import EventFortune from '../components/EventFortune'
import EventGift from '../components/EventGift'
import EventLantern from '../components/EventLantern'
import EventSlip from '../components/EventSlip'
import EventWish from '../components/EventWish'
import { asset, assetSrcSet } from '../lib/asset'
import { sortByPromoPriority } from '../lib/eventPromo'
import {
  browserStore,
  hasEventRecords,
  readLegacyDraws,
  writeLegacyDraws,
} from '../lib/eventPlay'
import type { KeyValueStore, LegacyDrawRecord } from '../lib/eventPlay'
import {
  daysUntilWindow,
  formatWindowLabel,
  shujiuDay,
  shujiuPeriod,
  toLocalDateKey,
  windowStatus,
} from '../lib/festival'
import { useNotice } from '../lib/useNotice'
import { useEventNow } from '../lib/useEventNow'
import { prefersReducedMotion, useIsCompactViewport } from '../lib/viewport'

export default function Events() {
  // 当前日期：挂载时取一次，本地零点自动刷新，页面重新可见时再取一次
  const now = useEventNow()
  const today = useMemo(() => toLocalDateKey(now), [now])
  const compact = useIsCompactViewport()
  const location = useLocation()

  // 正在进行的活动按「窗口剩余天数少的在前」排序：今天就结束的活动排在最前，
  // 与首页弹窗用的是同一条优先级规则；冬至等仍在有效期内的活动照常陈列在其后
  const ongoing = useMemo(
    () =>
      sortByPromoPriority(
        festivalEvents.filter((e) => windowStatus(now, e.window.from, e.window.to) === 'ongoing'),
        now,
      ),
    [now],
  )
  const others = useMemo(
    () => festivalEvents.filter((e) => windowStatus(now, e.window.from, e.window.to) !== 'ongoing'),
    [now],
  )
  // 活动不在进行中、但本机留有记录：仍然把记录陈列出来，不因活动结束而消失
  const archived = useMemo(
    () => others.filter((e) => hasEventRecords(browserStore, e.id)),
    [others],
  )

  // 从首页入口或弹窗带锚点进来时，滚到对应活动
  useEffect(() => {
    const id = location.hash.replace(/^#/, '')
    if (!id) return
    const timer = window.setTimeout(() => {
      document
        .getElementById(id)
        ?.scrollIntoView({ block: 'start', behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
    }, 0)
    return () => window.clearTimeout(timer)
  }, [location.hash])

  return (
    <div className="page page-events">
      {ongoing.length === 0 ? (
        <div className="event-idle">
          <p className="page-kicker">岁时 · 节日</p>
          <h1 className="page-title">岁时</h1>
          <div className="divider" aria-hidden="true">
            <span>◆</span>
          </div>
          <p className="page-desc">
            眼下没有正在进行的节日。枫国的节气自冬至起数九；节气与节日一到，便自己推门。
          </p>
        </div>
      ) : (
        ongoing.map((event) => (
          <EventPanel
            event={event}
            now={now}
            today={today}
            compact={compact}
            locked={false}
            key={event.id}
          />
        ))
      )}

      {others.length > 0 && (
        <section className="event-others">
          <h2 className="event-section-title">其他活动</h2>
          <ul className="event-list">
            {others.map((event) => {
              const status = windowStatus(now, event.window.from, event.window.to)
              const until = daysUntilWindow(now, event.window.from)
              return (
                <li className="event-item" key={event.id}>
                  <span className="event-item-name">{event.name}</span>
                  <span className="event-item-window">
                    {formatWindowLabel(event.window.from, event.window.to)}
                  </span>
                  <span className={`event-item-status is-${status}`}>
                    {status === 'upcoming' && until !== null
                      ? `即将开始 · ${until} 天后`
                      : '已结束'}
                  </span>
                </li>
              )
            })}
          </ul>

          {archived.map((event) => (
            <EventPanel
              event={event}
              now={now}
              today={today}
              compact={compact}
              locked
              key={event.id}
            />
          ))}
        </section>
      )}

    </div>
  )
}

export interface EventPanelProps {
  event: FestivalEvent
  now: Date
  today: string
  compact: boolean
  /** 活动不在进行中：只陈列记录，不能再点灯、抽签 */
  locked: boolean
  /** 记录存储；默认走浏览器本地存储 */
  store?: KeyValueStore
}

export function EventPanel({
  event,
  now,
  today,
  compact,
  locked,
  store: kv = browserStore,
}: EventPanelProps) {
  const status = windowStatus(now, event.window.from, event.window.to)
  const [store, setStore] = useState<LegacyDrawRecord>(() => readLegacyDraws(kv, event.id))
  const [notice, setNotice] = useNotice()

  const day = useMemo(() => (event.solstice ? shujiuDay(now, event.solstice) : 0), [event.solstice, now])
  const period = shujiuPeriod(day)
  // 今日该抽的那一支：由数九第 N 天决定，九支签一一对应一九至九九
  const todayIndex = period > 0 ? period - 1 : -1
  const todayDraw = event.game && todayIndex >= 0 ? event.game.draws[todayIndex] : null
  const drawnToday = store.lastDate === today && todayIndex >= 0 && store.drawn.includes(todayIndex)

  const draw = useCallback(() => {
    if (locked || !event.game || todayIndex < 0) return
    const drawn = store.drawn.includes(todayIndex) ? store.drawn : [...store.drawn, todayIndex]
    const next: LegacyDrawRecord = { drawn, lastDate: today }
    if (!writeLegacyDraws(kv, event.id, next)) {
      setNotice('浏览器拒绝写入本地存储，今日抽签没能保存。')
      return
    }
    setNotice('')
    setStore(next)
  }, [event.game, event.id, kv, locked, setNotice, store.drawn, today, todayIndex])

  const letterHref = useMemo(() => {
    if (!event.letter) return '/ruyi'
    const p = new URLSearchParams()
    if (event.letter.prefill.to) p.set('to', event.letter.prefill.to)
    p.set('title', event.letter.prefill.title)
    p.set('body', event.letter.prefill.body)
    return `/ruyi?${p.toString()}`
  }, [event.letter])

  const letterFirstLine = event.letter
    ? (event.letter.prefill.body.split('\n').filter(Boolean)[0] ?? '')
    : ''

  const scrollToCta = useCallback(() => {
    if (!event.cta) return
    document.getElementById(`${event.id}-${event.cta.target}`)?.scrollIntoView({
      block: 'start',
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    })
  }, [event.cta, event.id])

  const until = daysUntilWindow(now, event.window.from)
  const singleDay = event.window.from === event.window.to
  const dateLabel = singleDay
    ? `${now.getFullYear()} 年 ${formatWindowLabel(event.window.from, event.window.to)}`
    : formatWindowLabel(event.window.from, event.window.to)

  return (
    <article className={`event-panel${locked ? ' is-archive' : ''}`} id={event.id}>
      {/* 海报式头图：图上叠字，标题不再重复 */}
      <header className={`event-poster${event.blessing ? ' is-rich' : ''}`}>
        <img
          className="event-poster-img"
          src={asset(event.image)}
          srcSet={assetSrcSet(event.image)}
          sizes="100vw"
          alt={event.imageAlt}
          width={1920}
          height={1080}
          decoding="async"
        />
        <div className="event-poster-veil" aria-hidden="true" />
        <div className="event-poster-text">
          <p className="event-poster-kicker">
            {event.kicker}
            <span className="event-kind-chip">{FESTIVAL_CATEGORY}</span>
          </p>
          <h1 className="event-poster-title">
            <span className="event-poster-name">{event.name}</span>
            <span className="event-poster-sub">{event.title}</span>
          </h1>
          {event.blessing && <p className="event-poster-blessing">{event.blessing}</p>}
          <p className="event-poster-window">
            <span className={`event-badge${locked ? ' is-archive' : ''}`}>
              {locked ? (status === 'upcoming' ? '即将开始' : '已结束') : '正在进行'}
            </span>
            {dateLabel}
          </p>
          {event.cta && !locked && (
            <div className="event-poster-cta">
              <button className="btn btn-primary" type="button" onClick={scrollToCta}>
                {event.cta.label}
              </button>
            </div>
          )}
        </div>
      </header>

      {locked && (
        <p className={`event-archive-note is-${status}`}>
          {status === 'upcoming'
            ? `即将开始 · ${until ?? '—'} 天后。这台设备上留着往年的记录。`
            : '本次已结束。这台设备上的记录仍然留着。'}
        </p>
      )}

      <div className="event-intro">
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
        <section className="event-block" id={`${event.id}-game`}>
          <div className="event-block-head">
            <h2 className="event-block-title">{event.game.title}</h2>
            {day > 0 ? (
              <p className="event-countdown">
                数九第 <b>{day}</b> 日 · 第 <b>{period}</b> 九
              </p>
            ) : (
              <p className="event-countdown">尚未入九，冬至之后才开签</p>
            )}
          </div>
          <p className="event-block-desc">{event.game.desc}</p>

          {/* 九宫格消寒图 */}
          <div className="event-grid" aria-label="消寒签收集进度">
            {event.game.draws.map((d, i) => (
              <div
                className={`event-cell${store.drawn.includes(i) ? ' is-drawn' : ''}`}
                key={d.label}
              >
                <span className="event-cell-label">{d.label}</span>
                <span className="event-cell-verse">{d.verse}</span>
              </div>
            ))}
          </div>

          {locked ? (
            <p className="event-progress">
              已得 {store.drawn.length} / {event.game.draws.length} 支
            </p>
          ) : (
            <>
              {todayDraw ? (
                drawnToday ? (
                  <EventSlip
                    mark="寒"
                    label={`${todayDraw.label} · 今日消寒签`}
                    verse={todayDraw.verse}
                    wish={todayDraw.wish}
                  />
                ) : (
                  // 抽签前不露签文与祝语：抽签的意义就在拆开的那一刻
                  <EventSlip
                    mark="寒"
                    label={`${todayDraw.label} · 今日消寒签`}
                    sealed
                    sealedWish="抽一支，看看今天的消寒签写的是什么。"
                  />
                )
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
                <span className="event-progress">
                  已得 {store.drawn.length} / {event.game.draws.length} 支
                </span>
              </div>
            </>
          )}
          {notice && <p className="toast">{notice}</p>}
        </section>
      )}

      {event.lantern && (
        <EventLantern
          event={event}
          lantern={event.lantern}
          today={today}
          now={now}
          compact={compact}
          locked={locked}
          store={kv}
        />
      )}

      {event.gift && (
        <EventGift
          event={event}
          gift={event.gift}
          today={today}
          now={now}
          locked={locked}
          store={kv}
        />
      )}

      {event.fortune && (
        <EventFortune
          event={event}
          fortune={event.fortune}
          today={today}
          now={now}
          locked={locked}
          store={kv}
        />
      )}

      {event.wish && <EventWish event={event} wish={event.wish} locked={locked} store={kv} />}

      {event.letter && !locked && (
        <section className="event-block">
          <div className="event-block-head">
            <h2 className="event-block-title">{event.letter.title}</h2>
          </div>
          <p className="event-block-desc">{event.letter.desc}</p>

          {/* 信笺预览：与如意坊的信纸同一种质感 */}
          <div className="event-letter">
            <p className="event-letter-to">致　{event.letter.prefill.to ?? '未具名'}</p>
            <h3 className="event-letter-title">{event.letter.prefill.title}</h3>
            <p className="event-letter-body">{letterFirstLine}</p>
          </div>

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
