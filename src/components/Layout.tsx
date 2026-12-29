import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'

const LINKS = [
  { to: '/hall', label: '枫国纪事' },
  { to: '/story', label: '故事' },
  { to: '/characters', label: '人物志' },
  { to: '/lore', label: '枫国秘闻' },
  { to: '/history', label: '历史大事件' },
  { to: '/events', label: '活动' },
  { to: '/ruyi', label: '如意坊' },
  { to: '/game', label: '互动游戏' },
]

export default function Layout() {
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()

  useEffect(() => setOpen(false), [pathname])

  return (
    <div className="site">
      <header className="nav">
        <div className="nav-inner">
          <Link to="/" className="brand" aria-label="返回《秋枫若葵》封面">
            <span className="brand-mark" aria-hidden="true">
              枫
            </span>
            <span className="brand-text">秋枫若葵</span>
          </Link>
          <button
            className="nav-toggle"
            aria-expanded={open}
            aria-label="展开导航"
            onClick={() => setOpen((v) => !v)}
          >
            <i />
            <i />
            <i />
          </button>
          <nav className={`nav-links${open ? ' open' : ''}`} aria-label="主导航">
            {LINKS.map((l) => (
              <NavLink key={l.to} to={l.to} className={({ isActive }) => (isActive ? 'active' : undefined)}>
                {l.label}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>

      <main className="main" id="main-content" tabIndex={-1}>
        <Outlet />
      </main>

      <footer className="footer">
        <p className="footer-title">《秋枫若葵》· 枫国纪事 · 如意坊</p>
        <p>原创东方奇幻小说官方网站 · 人物立绘与场景图由 AI 生成</p>
      </footer>
    </div>
  )
}
