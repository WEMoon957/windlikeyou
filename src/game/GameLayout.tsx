import { Suspense, useEffect } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { gameApi } from './api'
import { bgm } from './audio'
import { BgmControls } from './audio/BgmControls'
import { GameProvider } from './GameContext'
import { gameModeCopy } from './modeCopy'
import './styles/game.css'

const TABS = [
  { to: '/game', label: '游戏大厅', end: true },
  { to: '/game/story', label: '剧情主线', end: false },
  { to: '/game/world', label: '世界探索', end: false },
  { to: '/game/characters', label: '角色图鉴', end: false },
  { to: '/game/skills', label: '技能', end: false },
  { to: '/game/clues', label: '线索档案', end: false },
  { to: '/game/endings', label: '结局收藏', end: false },
  { to: '/game/progress', label: '我的进度', end: false },
  { to: '/game/membership', label: '会员与解锁', end: false },
]

export default function GameLayout() {
  const copy = gameModeCopy(gameApi.mode)

  // 音乐生命周期跟随游戏布局：进入游戏区时绑定手势/可见性监听，卸载时释放音频资源。
  // 游戏区内部路由切换不会卸载 GameLayout，因此同一音频实例会继续播放，不会重启。
  useEffect(() => {
    bgm.attach()
    return () => bgm.dispose()
  }, [])

  return (
    <GameProvider>
      <div className="g-wrap">
        <div className="g-topline">
          <header className="g-head">
            <p className="g-kicker">枫国纪事 · 互动游戏</p>
            <h1 className="g-title">互动游戏平台</h1>
          </header>
          <div className="g-head-meta">
            <span className="g-phase">{copy.phase}</span>
            <BgmControls />
          </div>
        </div>

        <p className={`g-notice ${gameApi.mode === 'http' ? 'is-cloud' : 'is-local'}`}>{copy.notice}</p>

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
