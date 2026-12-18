import { useEffect } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { Brain, House, LibraryBig, UserRound } from 'lucide-react'
import { BrandMark } from './BrandMark'

const NAV_ITEMS = [
  { to: '/', label: '学习', icon: House, end: true },
  { to: '/library', label: '词库', icon: LibraryBig, end: false },
  { to: '/review', label: '复习', icon: Brain, end: false },
  { to: '/profile', label: '我的', icon: UserRound, end: false },
] as const

export function AppShell() {
  const { pathname } = useLocation()
  const focusMode = pathname === '/study'

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])

  return (
    <div className={`app-shell ${focusMode ? 'app-shell--focus' : ''}`.trim()}>
      <div className="ambient" aria-hidden="true">
        <span className="ambient-orb ambient-orb-a" />
        <span className="ambient-orb ambient-orb-b" />
        <span className="ambient-orb ambient-orb-c" />
        <span className="ambient-grain" />
        <span className="ambient-mono">m</span>
      </div>

      <a className="skip-link" href="#main-content">
        跳到主要内容
      </a>

      <aside className="rail" aria-label="主导航">
        <NavLink to="/" className="rail-brand" aria-label="墨词首页">
          m
        </NavLink>
        <nav className="rail-links" aria-label="页面">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon
            return (
              <NavLink key={item.to} to={item.to} end={item.end} className="rail-link">
                <Icon aria-hidden="true" />
                {item.label}
              </NavLink>
            )
          })}
        </nav>
        <span className="rail-mark" aria-hidden="true">
          MOCI
        </span>
      </aside>

      <main className="app-main" id="main-content">
        {focusMode ? (
          <Outlet />
        ) : (
          <div className="page-enter" key={pathname}>
            <Outlet />
          </div>
        )}
      </main>

      {!focusMode && (
        <nav className="dock" aria-label="主导航">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon
            return (
              <NavLink key={item.to} to={item.to} end={item.end} className="dock-item">
                <Icon aria-hidden="true" />
                {item.label}
              </NavLink>
            )
          })}
        </nav>
      )}
    </div>
  )
}

export { BrandMark }
