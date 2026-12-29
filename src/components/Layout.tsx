import { useCallback, useEffect, useRef, useState } from 'react'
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
  const toggleRef = useRef<HTMLButtonElement>(null)
  const navRef = useRef<HTMLElement>(null)

  useEffect(() => setOpen(false), [pathname])

  /** 关闭菜单并把焦点还给汉堡按钮（键盘用户不会“丢失焦点”） */
  const close = useCallback((returnFocus = true) => {
    setOpen(false)
    if (returnFocus) toggleRef.current?.focus()
  }, [])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        close()
      }
    }
    const onPointer = (e: PointerEvent) => {
      const target = e.target as Node
      if (!navRef.current?.contains(target) && !toggleRef.current?.contains(target)) close(false)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onPointer)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onPointer)
    }
  }, [close, open])

  const toggle = () => {
    setOpen((v) => {
      const next = !v
      if (next) {
        // 打开后把焦点移到第一个导航项，键盘用户可直接继续操作
        window.setTimeout(() => navRef.current?.querySelector('a')?.focus(), 0)
      }
      return next
    })
  }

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
            ref={toggleRef}
            aria-expanded={open}
            aria-controls="site-nav"
            aria-label={open ? '收起导航' : '展开导航'}
            onClick={toggle}
          >
            <i />
            <i />
            <i />
          </button>
          <nav
            id="site-nav"
            ref={navRef}
            className={`nav-links${open ? ' open' : ''}`}
            aria-label="主导航"
          >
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
