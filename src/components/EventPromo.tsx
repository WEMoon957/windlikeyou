/**
 * 首页活动弹窗：活动窗口内首次进入首页时弹出，跨过本地零点后也可自动弹出新活动。
 *
 * - 只在活动窗口内出现；一次会话只弹一次（sessionStorage 在同标签页内跨刷新保留）；
 * - 支持 ESC、点遮罩、关闭按钮三种方式关闭；
 * - 打开时焦点落到主按钮并在弹窗内循环，背景设为 inert / aria-hidden；
 * - 关闭后焦点归还给打开前的元素。
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { festivalEvents } from '../data/events'
import { asset } from '../lib/asset'
import { selectPromoEvent } from '../lib/eventPromo'
import { useEventNow } from '../lib/useEventNow'

const PROMO_KEY = 'qf-rk:event-promo'
const FOCUSABLE = 'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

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
  const now = useEventNow()
  const [event, setEvent] = useState<ReturnType<typeof selectPromoEvent>>(null)
  const [open, setOpen] = useState(false)
  const promoRef = useRef<HTMLDivElement>(null)
  const enterRef = useRef<HTMLButtonElement>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)
  const restoreFocusRef = useRef(false)

  // 未打开时随 now 变化重新挑选（跨过零点进入 1 月 1 日会自动弹出元旦活动）
  useEffect(() => {
    if (open) return
    const next = selectPromoEvent(festivalEvents, now, shownPromos())
    if (next) {
      setEvent(next)
      setOpen(true)
    }
  }, [now, open])

  const restoreFocus = useCallback(() => {
    if (!restoreFocusRef.current) return
    restoreFocusRef.current = false
    const el = previousFocusRef.current
    if (el && el.isConnected) el.focus({ preventScroll: true })
  }, [])

  const close = useCallback(() => {
    if (!event) return
    markShown(event.id)
    setOpen(false)
    window.setTimeout(restoreFocus, 0)
  }, [event, restoreFocus])

  const enter = useCallback(() => {
    if (!event) return
    markShown(event.id)
    restoreFocusRef.current = false
    setOpen(false)
    navigate(`/events#${event.id}`)
  }, [event, navigate])

  useEffect(() => {
    if (!open) return
    const modal = promoRef.current
    const active = document.activeElement
    previousFocusRef.current = active instanceof HTMLElement ? active : null
    restoreFocusRef.current = true

    // 背景兄弟节点设为 inert + aria-hidden，键盘与读屏都不会进入遮罩后的内容
    const parent = modal?.parentElement ?? null
    const hidden: { el: Element; aria: string | null; inert: boolean }[] = []
    if (parent) {
      for (const el of Array.from(parent.children)) {
        if (el === modal) continue
        hidden.push({ el, aria: el.getAttribute('aria-hidden'), inert: el.hasAttribute('inert') })
        el.setAttribute('inert', '')
        el.setAttribute('aria-hidden', 'true')
      }
    }

    enterRef.current?.focus()

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        close()
        return
      }
      if (e.key !== 'Tab' || !promoRef.current) return
      const items = Array.from(promoRef.current.querySelectorAll<HTMLElement>(FOCUSABLE))
      if (items.length === 0) {
        e.preventDefault()
        return
      }
      const first = items[0]
      const last = items[items.length - 1]
      const focused = document.activeElement
      if (e.shiftKey) {
        if (focused === first || !promoRef.current.contains(focused)) {
          e.preventDefault()
          last.focus()
        }
      } else if (focused === last || !promoRef.current.contains(focused)) {
        e.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      for (const h of hidden) {
        if (!h.inert) h.el.removeAttribute('inert')
        if (h.aria === null) h.el.removeAttribute('aria-hidden')
        else h.el.setAttribute('aria-hidden', h.aria)
      }
    }
  }, [open, close])

  if (!open || !event) return null

  return (
    <div className="promo" role="presentation" onClick={close}>
      <div
        className="promo-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="promo-title"
        ref={promoRef}
        onClick={(e) => e.stopPropagation()}
      >
        <figure className="promo-figure">
          <img src={asset(event.image)} alt={event.imageAlt} width={1920} height={1080} />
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
