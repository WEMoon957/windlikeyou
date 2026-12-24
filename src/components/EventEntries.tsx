/**
 * 首页的常驻活动入口：正在进行的活动并列成卡片，点进对应活动。
 *
 * 弹窗一次会话只弹一个，剩下的活动靠这里的入口进入，不会漏掉。
 */
import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { festivalEvents, festivalKindLabel, festivalKindOf } from '../data/events'
import { ongoingEvents } from '../lib/eventPromo'
import { formatWindowLabel } from '../lib/festival'

export default function EventEntries() {
  const now = useMemo(() => new Date(), [])
  const active = ongoingEvents(festivalEvents, now)

  if (active.length === 0) return null

  return (
    <nav className="cover-events" aria-label="正在进行的节日活动">
      {active.map((event) => (
        <Link className="cover-event" to={`/events#${event.id}`} key={event.id}>
          <span className="cover-event-kicker">{festivalKindLabel[festivalKindOf(event)]}</span>
          <span className="cover-event-name">
            {event.name} · {event.title}
          </span>
          <span className="cover-event-window">
            {formatWindowLabel(event.window.from, event.window.to)}
          </span>
        </Link>
      ))}
    </nav>
  )
}
