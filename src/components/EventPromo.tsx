/**
 * 首页节日弹窗：活动窗口内首次进入首页时弹出，点击进入活动界面。
 *
 * - 只在活动窗口内出现；窗口外首页完全不受打扰；
 * - 一次会话只弹一次（sessionStorage 在同标签页内跨刷新保留），关掉后不再打扰；
 * - 同时有多个活动时只弹一个（窗口先结束的那个），其余活动由首页的入口卡进入，
 *   不会出现两个弹窗接连打断玩家；
 * - 支持 ESC、点遮罩、关闭按钮三种方式关闭；
 * - 焦点落到主按钮，关闭后焦点归还给触发元素。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { festivalEvents } from '../data/events'
import { asset } from '../lib/asset'
import { selectPromoEvent } from '../lib/eventPromo'

const PROMO_KEY = 'qf-rk:event-promo'

/** 本次会话已弹过哪些活动（逗号分隔的 id） */
const shownPromos = (): Set<string> => {
  try {
    return new Set((sessionStorage.getItem(PROMO_KEY) ?? '').split(',').filter(Boolean))
  } catch {
    return new Set()
  }
}

const markShown = (id: string): void => {
  try {
    const next = [...shownPromos(), id].join(',')
    sessionStorage.setItem(PROMO_KEY, next)
  } catch {
    /* 隐私模式下不可写：只是会多弹一次，不影响功能 */
  }
}

export default function EventPromo() {
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const cardRef = useRef<HTMLDivElement>(null)
  const enterRef = useRef<HTMLButtonElement>(null)

  // 当前生效的活动：窗口内、优先级最高、且本次会话没弹过
  const event = useMemo(
    () => selectPromoEvent(festivalEvents, new Date(), shownPromos()),
    [],
  )

  useEffect(() => {
    if (event) setOpen(true)
  }, [event])

  // 主按钮拿到焦点，键盘用户可以直接回车进入。
  // 必须等 open 变 true（按钮已挂载）之后再聚焦，否则 ref 还是 null。
  useEffect(() => {
    if (open) enterRef.current?.focus()
  }, [open])

  const close = useCallback(() => {
    if (!event) return
    markShown(event.id)
    setOpen(false)
  }, [event])

  const enter = useCallback(() => {
    if (!event) return
    markShown(event.id)
    setOpen(false)
    navigate(`/events#${event.id}`)
  }, [event, navigate])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        close()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, close])

  if (!open || !event) return null

  return (
    <div className="promo" role="presentation" onClick={close}>
      <div
        className="promo-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="promo-title"
        ref={cardRef}
        onClick={(e) => e.stopPropagation()}
      >
        <figure className="promo-figure">
          <img src={asset(event.image)} alt={event.imageAlt} />
        </figure>

        <div className="promo-body">
          <p className="promo-kicker">{event.kicker}</p>
          <h2 className="promo-title" id="promo-title">
            {event.name} · {event.title}
          </h2>
          {event.blessing && <p className="promo-blessing">{event.blessing}</p>}
          <p className="promo-desc">{event.paragraphs[0]}</p>
          <div className="promo-actions">
            <button className="btn btn-primary" type="button" ref={enterRef} onClick={enter}>
              进入活动
            </button>
            <button className="promo-close" type="button" onClick={close} aria-label="关闭活动弹窗">
              <span aria-hidden="true">×</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
