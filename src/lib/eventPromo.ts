/**
 * 首页节日弹窗的挑选规则（纯函数）。
 *
 * - 只有正在进行的活动才会弹；
 * - 同时有多个活动时，窗口剩余天数少的优先（今天就结束的活动先提醒），相同则按声明顺序；
 * - 一次会话只弹一个：本次会话已经弹过任何活动就不再弹，
 *   避免冬至和平安夜的弹窗接连打断玩家。首页另有常驻的活动入口卡，不会漏掉另一个活动。
 */
import type { FestivalEvent } from '../data/events'
import { daysUntilWindowEnd, isWithinWindow } from './festival'

export function ongoingEvents(events: readonly FestivalEvent[], now: Date): FestivalEvent[] {
  return events.filter((e) => isWithinWindow(now, e.window.from, e.window.to))
}

export function sortByPromoPriority(
  events: readonly FestivalEvent[],
  now: Date,
): FestivalEvent[] {
  return [...events].sort((a, b) => {
    const ra = daysUntilWindowEnd(now, a.window.to) ?? Number.MAX_SAFE_INTEGER
    const rb = daysUntilWindowEnd(now, b.window.to) ?? Number.MAX_SAFE_INTEGER
    return ra - rb
  })
}

export function selectPromoEvent(
  events: readonly FestivalEvent[],
  now: Date,
  shown: ReadonlySet<string>,
): FestivalEvent | null {
  if (shown.size > 0) return null
  const active = ongoingEvents(events, now)
  if (active.length === 0) return null
  return sortByPromoPriority(active, now)[0] ?? null
}
