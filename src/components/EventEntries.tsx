/**
 * 首页的常驻活动入口：正在进行的活动并列成卡片，点进对应活动。
 * 使用 useEventNow 在本地零点自动刷新，跨年夜打开首页也能在 1 月 1 日自动看到新活动。
 */
import { Link } from 'react-router-dom'
import { FESTIVAL_CATEGORY, festivalEvents } from '../data/events'
import { ongoingEvents } from '../lib/eventPromo'
import { formatWindowLabel } from '../lib/festival'
import { useEventNow } from '../lib/useEventNow'

export default function EventEntries() {
  const now = useEventNow()
  const active = ongoingEvents(festivalEvents, now)

  if (active.length === 0) return null

  return (
    <nav className="cover-events" aria-label="正在进行的活动">
      {active.map((event) => (
        <Link className="cover-event" to={`/events#${event.id}`} key={event.id}>
          <span className="cover-event-kicker">{FESTIVAL_CATEGORY}</span>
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
