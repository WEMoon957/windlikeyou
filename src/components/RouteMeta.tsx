import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import { telemetry, TELEMETRY_EVENTS } from '../lib/telemetry'
import { attributionProps, captureAttribution } from '../lib/attribution'

const DEFAULT_TITLE = '秋枫若葵 · 枫国纪事 · 如意坊'
const ROUTES: { prefix: string; title: string }[] = [
  { prefix: '/game/story', title: '互动游戏 · 剧情主线' },
  { prefix: '/game/world', title: '互动游戏 · 世界探索' },
  { prefix: '/game/characters', title: '互动游戏 · 角色图鉴' },
  { prefix: '/game/clues', title: '互动游戏 · 线索档案' },
  { prefix: '/game/endings', title: '互动游戏 · 结局收藏' },
  { prefix: '/game/progress', title: '互动游戏 · 我的进度' },
  { prefix: '/game/membership', title: '互动游戏 · 会员与解锁' },
  { prefix: '/game', title: '互动游戏' },
  { prefix: '/hall', title: '枫国纪事' },
  { prefix: '/story', title: '故事' },
  { prefix: '/characters', title: '人物志' },
  { prefix: '/lore', title: '枫国秘闻' },
  { prefix: '/history', title: '历史大事件' },
  { prefix: '/events', title: '活动' },
  { prefix: '/ruyi', title: '如意坊' },
]

export function routeTitle(pathname: string): string {
  const hit = ROUTES.find((r) => pathname === r.prefix || pathname.startsWith(`${r.prefix}/`))
  return hit ? `${hit.title} · 秋枫若葵` : DEFAULT_TITLE
}

/** 每个路由同步 document.title，并在 SPA 切页后把焦点移到主内容区，方便键盘与读屏用户 */
export default function RouteMeta() {
  const { pathname } = useLocation()
  const first = useRef(true)

  // 首次挂载时锁定本次会话的首次触点：后续切页不会覆盖
  useEffect(() => {
    captureAttribution()
  }, [])

  useEffect(() => {
    document.title = routeTitle(pathname)
    // 页面浏览是激活漏斗的第一步：只报路由与渠道归因，不带任何身份信息
    telemetry.track(TELEMETRY_EVENTS.pageView, { path: pathname, ...attributionProps() })
  }, [pathname])

  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    const main = document.getElementById('main-content')
    main?.focus({ preventScroll: true })
  }, [pathname])

  return null
}
