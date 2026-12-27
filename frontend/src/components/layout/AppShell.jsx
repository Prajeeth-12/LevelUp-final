import React, { useState, useEffect, useRef } from 'react'
import { NavLink, useNavigate, useLocation } from 'react-router-dom'
import {
  LayoutDashboard, ListTodo, SunMoon, Compass, Sparkles, User, LogOut, Network, FileText, KeyRound, ChevronDown, Layers3, ExternalLink,
} from 'lucide-react'
import { signOut } from 'firebase/auth'
import { auth, getEffectiveUser } from '../../firebase'
import { useTheme } from '../../contexts/ThemeContext'
import { AIChatDrawer } from '../chat/AIChatDrawer'

// ─── Navigation config ───────────────────────────────────────────────────────
const NAV_MAIN = [
  { to: '/dashboard', label: 'Home',    icon: LayoutDashboard },
  { to: '/planner',   label: 'Planner', icon: Compass },
  { to: '/tasks',     label: 'Tasks',   icon: ListTodo },
  { to: '/graph',     label: 'Graph',   icon: Network },
  { to: '/notes',     label: 'Notes',   icon: FileText },
]

// ─── Mobile Bottom Bar (shown on <768px) ────────────────────────────────────
const MOBILE_TABS = [
  { to: '/dashboard', label: 'Home',    icon: LayoutDashboard },
  { to: '/planner',   label: 'Planner', icon: Compass },
  { to: '/tasks',     label: 'Tasks',   icon: ListTodo },
  { to: '/graph',     label: 'Graph',   icon: Network },
  { to: '/notes',     label: 'Notes',   icon: FileText },
  { to: '/profile',   label: 'Account', icon: User },
]

// ─── AppShell ────────────────────────────────────────────────────────────────
export const AppShell = ({ children, fullBleed = false }) => {
  const navigate = useNavigate()
  const location = useLocation()
  const currentUser = getEffectiveUser()
  const { theme, toggleTheme } = useTheme()
  const menuRef = useRef(null)

  const [scrolled, setScrolled]         = useState(false)
  const [accountOpen, setAccountOpen]   = useState(false)
  const [chatOpen, setChatOpen]         = useState(() => {
    if (typeof window === 'undefined') return false
    return localStorage.getItem('levelup_ai_panel_open') === 'true'
  })
  const [panelWidth, setPanelWidth]     = useState(() => {
    if (typeof window === 'undefined') return 400
    const saved = Number(localStorage.getItem('levelup_ai_panel_width'))
    return Number.isFinite(saved) && saved >= 320 && saved <= 820 ? saved : 400
  })
  const [dockSide, setDockSide]         = useState(() => {
    if (typeof window === 'undefined') return 'right'
    return localStorage.getItem('levelup_ai_panel_side') === 'left' ? 'left' : 'right'
  })
  const [isResizing, setIsResizing]     = useState(false)
  const [isDesktop, setIsDesktop]       = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)').matches : true
  )

  const updateChatOpen = (nextOrUpdater) => {
    setChatOpen((prev) => {
      const next = typeof nextOrUpdater === 'function' ? nextOrUpdater(prev) : Boolean(nextOrUpdater)
      try { localStorage.setItem('levelup_ai_panel_open', String(next)) } catch {}
      return next
    })
  }

  useEffect(() => {
    try { localStorage.setItem('levelup_ai_panel_width', String(panelWidth)) } catch {}
  }, [panelWidth])

  useEffect(() => {
    try { localStorage.setItem('levelup_ai_panel_side', dockSide) } catch {}
  }, [dockSide])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const mqDesktop = window.matchMedia('(min-width: 1024px)')
    const onDesktop = (e) => setIsDesktop(e.matches)
    mqDesktop.addEventListener('change', onDesktop)
    return () => mqDesktop.removeEventListener('change', onDesktop)
  }, [])

  // Global Ctrl + / shortcut to toggle AI Side Panel
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === '/' || e.key === '?')) {
        e.preventDefault()
        updateChatOpen((prev) => !prev)
      } else if (e.key === 'Escape') {
        setAccountOpen(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  useEffect(() => {
    if (!accountOpen) return
    const onDown = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) setAccountOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [accountOpen])

  useEffect(() => {
    setAccountOpen(false)
  }, [location.pathname, location.search])

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 4)
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  const userEmail = currentUser?.email || ''
  const userName  = currentUser?.displayName || userEmail.split('@')[0] || 'Engineer'
  const userInit  = userName.charAt(0).toUpperCase()

  const handleLogout = async () => {
    setAccountOpen(false)
    await signOut(auth)
    navigate('/login')
  }

  const pagePathName = (() => {
    const map = {
      '/dashboard': 'home',
      '/planner':   'planner',
      '/tasks':     'tasks',
      '/skills':    'skills & portfolio',
      '/graph':     'graph',
      '/notes':     'notes',
      '/portfolio': 'skills & portfolio',
      '/profile':   'account',
    }
    return map[location.pathname] || location.pathname.replace('/', '') || 'home'
  })()

  return (
    <div className="app-shell bg-background min-h-screen">
      {/* ── Main Full-Width Layout Column (No Fixed Left Sidebar) ───────── */}
      <div
        className="flex flex-col flex-1 min-w-0 min-h-screen"
        style={{
          marginLeft: chatOpen && isDesktop && dockSide === 'left' ? `${panelWidth}px` : '0px',
          marginRight: chatOpen && isDesktop && dockSide === 'right' ? `${panelWidth}px` : '0px',
          transition: isResizing
            ? 'none'
            : 'margin-left 220ms cubic-bezier(0.22, 1, 0.36, 1), margin-right 220ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      >
        {/* Top Navbar */}
        <header
          className={`sticky top-0 z-30 flex items-center justify-between gap-2 sm:gap-3 px-3 sm:px-5 bg-background/90 backdrop-blur-xl border-b border-border transition-shadow ${
            scrolled ? 'shadow-2xs' : ''
          }`}
          style={{ height: 'var(--topbar-h)' }}
        >
          {/* Left: Brand Logo */}
          <button
            type="button"
            onClick={() => navigate('/dashboard')}
            className="flex items-center gap-2 hover:opacity-90 transition-opacity shrink-0"
            title="LevelUP Home"
          >
            <img src="/logo.png" alt="LevelUP" className="h-6 w-auto object-contain dark:hidden" />
            <img src="/logo-white.png" alt="LevelUP" className="h-6 w-auto object-contain hidden dark:block" />
          </button>

          {/* Center: Clean Top Navigation Pills (md+) */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-0.5 sm:gap-1 p-1 rounded-full bg-secondary/75 border border-border/80"
          >
            {NAV_MAIN.map((item) => {
              const Icon = item.icon
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    `inline-flex items-center gap-1.5 ${chatOpen ? 'px-2.5' : 'px-3 lg:px-3.5'} py-1.5 rounded-full text-xs font-semibold transition-all whitespace-nowrap ${
                      isActive
                        ? 'bg-card text-foreground shadow-2xs border border-border/70 font-bold'
                        : 'text-muted-foreground hover:text-foreground hover:bg-card/40 border border-transparent'
                    }`
                  }
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{item.label}</span>
                </NavLink>
              )
            })}
          </nav>

          {/* Right: Ask AI, Theme Toggle & Account Dropdown */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => updateChatOpen((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 ${chatOpen ? 'px-3' : 'px-3.5'} py-1.5 rounded-full text-xs font-bold transition-all whitespace-nowrap ${
                chatOpen
                  ? 'bg-orange-600 text-white ring-2 ring-orange-500/30 shadow-xs'
                  : 'bg-orange-600 hover:bg-orange-700 text-white shadow-2xs'
              }`}
              title="Toggle AI Side Panel (Ctrl + /)"
              aria-pressed={chatOpen}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{chatOpen ? 'AI Panel' : 'Ask AI'}</span>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-semibold text-muted-foreground bg-secondary/80 border border-border hover:text-foreground hover:bg-secondary transition-colors"
              title={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
              aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
            >
              <SunMoon className="w-3.5 h-3.5" />
              {!chatOpen && <span className="hidden lg:inline">{theme === 'light' ? 'Light' : 'Dark'}</span>}
            </button>

            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => setAccountOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 pl-1 pr-2 py-1 rounded-full bg-secondary/80 border border-border hover:border-orange-500/50 transition-colors"
                title={userName}
                aria-expanded={accountOpen}
                aria-haspopup="menu"
              >
                <span className="w-6 h-6 rounded-full bg-card border border-border text-foreground font-bold text-[11px] flex items-center justify-center">
                  {userInit}
                </span>
                <ChevronDown className="w-3 h-3 text-muted-foreground" />
              </button>

              {accountOpen && (
                <div
                  role="menu"
                  className="absolute right-0 mt-2 w-56 rounded-2xl bg-card border border-border shadow-xl p-1.5 z-50 text-xs space-y-0.5"
                >
                  <div className="px-3 py-2 border-b border-border/80 mb-1">
                    <div className="font-bold text-foreground truncate">{userName}</div>
                    {userEmail && (
                      <div className="text-[11px] text-muted-foreground truncate">{userEmail}</div>
                    )}
                  </div>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => navigate('/profile')}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-secondary text-foreground font-medium text-left transition-colors"
                  >
                    <User className="w-3.5 h-3.5 text-muted-foreground" />
                    <span>Account &amp; Profile</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => navigate('/portfolio?tab=skills')}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-secondary text-foreground font-medium text-left transition-colors"
                  >
                    <Layers3 className="w-3.5 h-3.5 text-emerald-500" />
                    <span>Skills &amp; Goals</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => navigate(`/u/${encodeURIComponent(currentUser?.uid || 'dev-bypass-user')}`)}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-secondary text-foreground font-medium text-left transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-indigo-500" />
                    <span>Public Portfolio</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => navigate('/profile?tab=account')}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-secondary text-foreground font-medium text-left transition-colors"
                  >
                    <KeyRound className="w-3.5 h-3.5 text-orange-500" />
                    <span>MCP Keys &amp; Backup</span>
                  </button>
                  <div className="pt-1 mt-1 border-t border-border/80">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleLogout}
                      className="w-full flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-destructive/10 text-destructive font-medium text-left transition-colors"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Sign out</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Page Content Container */}
        <main className={`flex-1 min-w-0 ${fullBleed ? 'flex flex-col pb-16 md:pb-0' : 'pb-20 md:pb-8'}`}>
          {children}
        </main>
      </div>

      {/* ── Mobile Bottom Bar ────────────────────────────────────────────── */}
      <nav className="mobile-bottom-bar md:hidden">
        {MOBILE_TABS.map((item) => {
          const Icon = item.icon
          const isActive = location.pathname === item.to
          return (
            <NavLink
              key={item.to}
              to={item.to}
              className={`mobile-nav-item ${isActive ? 'active' : ''}`}
            >
              <Icon style={{ width: 20, height: 20 }} />
              <span style={{ fontSize: '10px' }}>{item.label}</span>
            </NavLink>
          )
        })}
      </nav>

      {/* ── AI Side Panel (Movable & Resizable Chrome-Gemini style, Ctrl+/) ─ */}
      <AIChatDrawer
        isOpen={chatOpen}
        onClose={() => updateChatOpen(false)}
        currentRoute={location.pathname + location.search}
        pageName={pagePathName}
        panelWidth={panelWidth}
        onPanelWidthChange={setPanelWidth}
        dockSide={dockSide}
        onDockSideChange={setDockSide}
        sidebarOffset="0px"
        isDesktop={isDesktop}
        isResizing={isResizing}
        onResizingChange={setIsResizing}
      />
    </div>
  )
}

export default AppShell
