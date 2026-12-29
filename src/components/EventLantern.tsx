/**
 * 点亮枫灯：每个本地自然日只能生成一份正式记录。
 *
 * 灯笼是页面内的装饰元素（宫灯轮廓 + 暖光），主视觉仍是正式插画。
 * 点亮后灯笼自左向右依次亮起，祝福与纪念记录随之出现；重复点击只提示「已点亮」，不再写记录。
 */
import { useCallback, useState } from 'react'
import type { CSSProperties } from 'react'
import type { FestivalEvent, FestivalLantern } from '../data/events'
import { browserStore, lightLantern, readLightEntries, writeLightEntries } from '../lib/eventPlay'
import type { KeyValueStore, LightEntry } from '../lib/eventPlay'
import { useNotice } from '../lib/useNotice'
import { lanternCount } from '../lib/viewport'

interface EventLanternProps {
  event: FestivalEvent
  lantern: FestivalLantern
  /** 本地自然日 YYYY-MM-DD */
  today: string
  now: Date
  /** 移动端：少挂两盏灯，动画更轻 */
  compact: boolean
  /** 活动不在进行中：只读往期记录，不能再点亮 */
  locked?: boolean
  store?: KeyValueStore
}

function LanternShape({ index }: { index: number }) {
  return (
    <span className="maple-lantern" style={{ '--i': index } as CSSProperties}>
      <svg className="maple-lantern-body" viewBox="0 0 48 76" aria-hidden="true" focusable="false">
        <path className="lantern-cord" d="M24 0 V8" />
        <rect className="lantern-cap" x="18" y="7" width="12" height="5" rx="1.5" />
        <path
          className="lantern-shell"
          d="M24 12 C11 15 7 25 7 36 C7 47 11 57 24 60 C37 57 41 47 41 36 C41 25 37 15 24 12 Z"
        />
        <path className="lantern-rib" d="M24 12 V60 M16 15 V57 M32 15 V57" />
        <rect className="lantern-cap" x="18" y="60" width="12" height="5" rx="1.5" />
        <path className="lantern-tassel" d="M24 65 V76" />
      </svg>
    </span>
  )
}

export default function EventLantern({
  event,
  lantern,
  today,
  now,
  compact,
  locked = false,
  store = browserStore,
}: EventLanternProps) {
  const [entries, setEntries] = useState<LightEntry[]>(() => readLightEntries(store, event.id))
  const [notice, setNotice] = useNotice()

  const litEntry = entries.find((e) => e.date === today) ?? null
  const lit = litEntry !== null
  const blessing = litEntry ? (lantern.blessings[litEntry.blessing] ?? null) : null
  const count = lanternCount(compact)

  const light = useCallback(() => {
    if (locked) return
    const result = lightLantern(entries, today, lantern.blessings.length, now)
    if (result.alreadyLit) {
      setNotice('今夜已经点亮过了，灯还替你亮着。')
      return
    }
    if (!result.entry) return
    if (!writeLightEntries(store, event.id, result.entries)) {
      setNotice('浏览器拒绝写入本地存储，今夜的记录没能留下，灯也没有点亮。')
      return
    }
    setNotice('')
    setEntries(result.entries)
  }, [entries, event.id, lantern.blessings.length, locked, now, setNotice, store, today])

  return (
    <section className="event-block lantern-block" id={`${event.id}-lantern`}>
      <div className="event-block-head">
        <h2 className="event-block-title">{lantern.title}</h2>
        <p className="event-countdown">{lit ? '已点亮 · 灯会亮到天亮' : '今夜只点一次'}</p>
      </div>
      <p className="event-block-desc">{lantern.desc}</p>

      {locked ? (
        <ul className="event-history">
          {entries.map((entry) => (
            <li className="event-history-item" key={entry.date}>
              <span className="event-history-date">{entry.date}</span>
              <span className="event-history-text">{lantern.blessings[entry.blessing] ?? ''}</span>
            </li>
          ))}
        </ul>
      ) : (
        <>
          <div
            className={`lantern-row${lit ? ' is-lit' : ''}`}
            role="img"
            aria-label={lit ? '檐下的枫灯已经点亮' : '檐下挂着一排还没有点亮的枫灯'}
          >
            {Array.from({ length: count }, (_, i) => (
              <LanternShape key={i} index={i} />
            ))}
          </div>

          {lit && blessing && (
            <div className="lantern-blessing" role="status">
              <p className="lantern-blessing-text">{blessing}</p>
              <p className="lantern-keepsake">
                {lantern.keepsake} · {litEntry.date}
              </p>
            </div>
          )}

          <div className="event-actions">
            <button
              className={`btn btn-primary${lit ? ' is-lit' : ''}`}
              type="button"
              aria-disabled={lit}
              onClick={light}
            >
              {lit ? lantern.litAction : lantern.action}
            </button>
          </div>
        </>
      )}

      {notice && <p className="toast">{notice}</p>}
    </section>
  )
}
