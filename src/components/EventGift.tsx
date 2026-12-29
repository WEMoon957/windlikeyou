/**
 * 圣诞礼物：每个本地自然日最多拆一份。
 *
 * 拆开前是一只系着缎带的礼物匣，礼物内容只在「今天已有记录」的分支里才按 entry.index 去礼物池取，
 * 密封分支拿不到任何礼物内容，DOM 里也不会提前出现。
 */
import { useCallback, useState } from 'react'
import type { FestivalEvent, FestivalGift } from '../data/events'
import { browserStore, giftView, openGift, readGiftEntries, writeGiftEntries } from '../lib/eventPlay'
import type { GiftEntry, KeyValueStore } from '../lib/eventPlay'
import { useNotice } from '../lib/useNotice'

interface EventGiftProps {
  event: FestivalEvent
  gift: FestivalGift
  /** 本地自然日 YYYY-MM-DD */
  today: string
  now: Date
  /** 活动不在进行中：只读往期记录，不能再拆 */
  locked?: boolean
  store?: KeyValueStore
}

function GiftBox() {
  return (
    <svg className="gift-box-svg" viewBox="0 0 96 84" aria-hidden="true" focusable="false">
      <rect className="gift-body" x="14" y="38" width="68" height="40" rx="3" />
      <rect className="gift-ribbon" x="44" y="38" width="8" height="40" />
      <g className="gift-lid">
        <rect className="gift-lid-rect" x="10" y="24" width="76" height="16" rx="3" />
        <rect className="gift-ribbon" x="44" y="24" width="8" height="16" />
        <path
          className="gift-bow"
          d="M48 24 C40 12 30 14 34 22 C38 26 44 24 48 24 Z M48 24 C56 12 66 14 62 22 C58 26 52 24 48 24 Z"
        />
      </g>
    </svg>
  )
}

export default function EventGift({
  event,
  gift,
  today,
  now,
  locked = false,
  store = browserStore,
}: EventGiftProps) {
  const [entries, setEntries] = useState<GiftEntry[]>(() => readGiftEntries(store, event.id))
  const [notice, setNotice] = useNotice()

  const view = giftView(entries, today)
  const opened = view.state === 'revealed' && view.entry !== null
  // 礼物内容只在已拆开时读取：密封态下 todayGift 恒为 null
  const todayGift = opened && view.entry ? (gift.gifts[view.entry.index] ?? null) : null
  const past = entries.filter((e) => e.date !== today)

  const open = useCallback(() => {
    if (locked) return
    const result = openGift(entries, today, gift.gifts.length, now)
    if (result.alreadyDrawn || !result.entry) return
    if (!writeGiftEntries(store, event.id, result.entries)) {
      setNotice('浏览器拒绝写入本地存储，今日的礼物没能保存。')
      return
    }
    setNotice('')
    setEntries(result.entries)
  }, [entries, event.id, gift.gifts.length, locked, now, setNotice, store, today])

  if (locked) {
    return (
      <section className="event-block" id={`${event.id}-gift`}>
        <div className="event-block-head">
          <h2 className="event-block-title">{gift.title}</h2>
          <p className="event-countdown">往期记录</p>
        </div>
        <p className="event-block-desc">{gift.desc}</p>
        <ul className="event-history">
          {entries.map((entry) => {
            const item = gift.gifts[entry.index]
            return (
              <li className="event-history-item" key={entry.date}>
                <span className="event-history-date">{entry.date}</span>
                <span className="event-history-text">{item ? item.label : ''}</span>
                {item && <span className="event-history-wish">{item.verse}</span>}
              </li>
            )
          })}
        </ul>
      </section>
    )
  }

  return (
    <section className="event-block gift-block" id={`${event.id}-gift`}>
      <div className="event-block-head">
        <h2 className="event-block-title">{gift.title}</h2>
        <p className="event-countdown">{opened ? '今日的礼物已拆' : '今日只此一份'}</p>
      </div>
      <p className="event-block-desc">{gift.desc}</p>

      <div
        className={`gift-box${opened ? ' is-open' : ''}`}
        role="img"
        aria-label={opened ? '礼物匣已经打开' : '阶前放着一只系着缎带的礼物匣'}
      >
        <GiftBox />
      </div>

      {opened && todayGift ? (
        <div className="gift-card">
          <span className="gift-card-mark" aria-hidden="true">
            礼
          </span>
          <p className="gift-card-label">{gift.cardLabel}</p>
          <p className="gift-card-name">{todayGift.label}</p>
          <p className="gift-card-verse">{todayGift.verse}</p>
          <p className="gift-card-wish">{todayGift.wish}</p>
        </div>
      ) : (
        <p className="gift-sealed">盒子还系着缎带，拆开才知道里面是什么。</p>
      )}

      <div className="event-actions">
        <button className="btn btn-primary" type="button" disabled={opened} onClick={open}>
          {opened ? gift.openedAction : gift.action}
        </button>
        <span className="event-progress">已拆 {entries.length} 份</span>
      </div>

      {past.length > 0 && (
        <ul className="event-history">
          {past.map((entry) => {
            const item = gift.gifts[entry.index]
            return (
              <li className="event-history-item" key={entry.date}>
                <span className="event-history-date">{entry.date}</span>
                <span className="event-history-text">{item ? item.label : ''}</span>
              </li>
            )
          })}
        </ul>
      )}

      {notice && <p className="toast">{notice}</p>}
    </section>
  )
}