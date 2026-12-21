import { Suspense } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { GameProvider } from './GameContext'
import './styles/game.css'

const TABS = [
  { to: '/game', label: '游戏大厅', end: true },
  { to: '/game/story', label: '剧情主线', end: false },
  { to: '/game/world', label: '世界探索', end: false },
  { to: '/game/characters', label: '角色图鉴', end: false },
  { to: '/game/clues', label: '线索档案', end: false },
  { to: '/game/endings', label: '结局收藏', end: false },
  { to: '/game/progress', label: '我的进度', end: false },
]

export default function GameLayout() {
  return (
    <GameProvider>
      <div className="g-wrap">
        <header className="g-head">
          <p className="g-kicker">枫国纪事 · 互动游戏</p>
          <h1 className="g-title">互动游戏平台</h1>
          <p className="g-phase">视觉小说样板 · 本地模式</p>
        </header>

        <p className="g-notice">
          当前为本地模式：剧情进度保存在本机浏览器（清除浏览器数据即丢失）；云端存档与账号需要后端模式。
        </p>

        <nav className="g-tabs" aria-label="游戏平台导航">
          {TABS.map((t) => (
            <NavLink key={t.to} to={t.to} end={t.end} className={({ isActive }) => (isActive ? 'active' : undefined)}>
              {t.label}
            </NavLink>
          ))}
        </nav>

        <Suspense fallback={<p className="g-loading">载入中…</p>}>
          <Outlet />
        </Suspense>
      </div>
    </GameProvider>
  )
}
