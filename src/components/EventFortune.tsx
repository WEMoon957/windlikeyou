/**
 * 节日祝签：每个本地自然日最多抽一次。
 *
 * 抽签前签纸是密封的——组件只在「今天已有记录」的分支里才按 entry.index 去签池取签文，
 * 密封分支拿不到任何签文，DOM 里也不会提前出现。
 */
import { useCallback, useState } from 'react'
import type { FestivalEvent, FestivalFortune } from '../data/events'
import {
  browserStore,
  drawFortune,
  fortuneView,
  readFortuneEntries,
  writeFortuneEntries,
} from '../lib/eventPlay'
import type { FortuneEntry, KeyValueStore } from '../lib/eventPlay'
import { useNotice } from '../lib/useNotice'
import EventSlip from './EventSlip'

interface EventFortuneProps {
  event: FestivalEvent
  fortune: FestivalFortune
  /** 本地自然日 YYYY-MM-DD */
  today: string
  now: Date
  /** 活动不在进行中：只读往期记录，不能再抽 */
  locked?: boolean
  store?: KeyValueStore
}

export default function EventFortune({
  event,
  fortune,
  today,
  now,
  locked = false,
  store = browserStore,
}: EventFortuneProps) {
  const [entries, setEntries] = useState<FortuneEntry[]>(() => readFortuneEntries(store, event.id))
  const [notice, setNotice] = useNotice()

  const view = fortuneView(entries, today)
  const revealed = view.state === 'revealed' && view.entry !== null
  // 签文只在已拆开时读取：密封态下 todayDraw 恒为 null
  const todayDraw = revealed && view.entry ? (fortune.draws[view.entry.index] ?? null) : null
  const past = entries.filter((e) => e.date !== today)

  const draw = useCallback(() => {
    if (locked) return
    const result = drawFortune(entries, today, fortune.draws.length, now)
    if (result.alreadyDrawn || !result.entry) return
    if (!writeFortuneEntries(store, event.id, result.entries)) {
      setNotice('浏览器拒绝写入本地存储，今日的祝签没能保存。')
      return
    }
    setNotice('')
    setEntries(result.entries)
  }, [entries, event.id, fortune.draws.length, locked, now, setNotice, store, today])

  if (locked) {
    return (
      <section className="event-block" id={`${event.id}-fortune`}>
        <div className="event-block-head">
          <h2 className="event-block-title">{fortune.title}</h2>
          <p className="event-countdown">往期记录</p>
        </div>
        <p className="event-block-desc">{fortune.desc}</p>
        <ul className="event-history">
          {entries.map((entry) => {
            const item = fortune.draws[entry.index]
            return (
              <li className="event-history-item" key={entry.date}>
                <span className="event-history-date">{entry.date}</span>
                <span className="event-history-text">
                  {item ? `${item.label} · ${item.verse}` : ''}
                </span>
                {item && <span className="event-history-wish">{item.wish}</span>}
              </li>
            )
          })}
        </ul>
      </section>
    )
  }

  return (
    <section className="event-block" id={`${event.id}-fortune`}>
      <div className="event-block-head">
        <h2 className="event-block-title">{fortune.title}</h2>
        <p className="event-countdown">{revealed ? '今日的签已拆' : '今日只此一支'}</p>
      </div>
      <p className="event-block-desc">{fortune.desc}</p>

      {revealed && todayDraw ? (
        <EventSlip
          mark={fortune.mark}
          label={`${todayDraw.label} · ${fortune.slipLabel}`}
          verse={todayDraw.verse}
          wish={todayDraw.wish}
        />
      ) : (
        <EventSlip
          mark={fortune.mark}
          label={fortune.sealedLabel}
          sealed
          sealedVerse="签还没有拆"
          sealedWish={fortune.sealedWish}
        />
      )}

      <div className="event-actions">
        <button
          className="btn btn-primary"
          type="button"
          disabled={revealed}
          onClick={draw}
        >
          {revealed ? fortune.drawnAction : fortune.action}
        </button>
        <span className="event-progress">
          已得 {entries.length} / {fortune.draws.length} 支
        </span>
      </div>

      {past.length > 0 && (
        <ul className="event-history">
          {past.map((entry) => {
            const item = fortune.draws[entry.index]
            return (
              <li className="event-history-item" key={entry.date}>
                <span className="event-history-date">{entry.date}</span>
                <span className="event-history-text">{item ? `${item.label} · ${item.verse}` : ''}</span>
              </li>
            )
          })}
        </ul>
      )}

      {notice && <p className="toast">{notice}</p>}
    </section>
  )
}
