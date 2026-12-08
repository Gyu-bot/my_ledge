import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { NavLink, Outlet, useLocation, useNavigationType } from 'react-router-dom'
import { Moon, PanelLeftClose, PanelLeftOpen, Sun } from 'lucide-react'
import { useWriteAccess } from '../hooks/useWriteAccess'
import { cn } from '../lib/utils'
import { Toaster } from '../components/ui/sonner'
import { TransactionSheetProvider } from '../features/transactions/TransactionSheetHost'
import { LedgerStatusBar } from './LedgerStatusBar'
import { MAIN_NAV, isNavActive, type NavItem } from './navigation'

type Theme = 'dark' | 'light'
const THEME_KEY = 'ds-theme'
const SIDEBAR_KEY = 'ds-sidebar-collapsed'

function readTheme(): Theme {
  if (typeof window === 'undefined') return 'dark'
  return window.localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark'
}

function readSidebarCollapsed(): boolean {
  if (typeof window === 'undefined') return false
  return window.localStorage.getItem(SIDEBAR_KEY) === '1'
}

function SideNavLink({ item, collapsed }: { item: NavItem; collapsed: boolean }) {
  const { pathname } = useLocation()
  const active = isNavActive(item, pathname)
  return (
    <NavLink
      to={item.path}
      title={collapsed ? item.label : undefined}
      aria-label={collapsed ? item.label : undefined}
      className={cn(
        'flex items-center rounded-md py-2 text-label transition-colors duration-fast',
        collapsed ? 'justify-center px-2' : 'gap-2.5 px-3',
        active
          ? 'bg-bg-selected font-semibold text-accent'
          : 'text-text-secondary hover:bg-bg-inset hover:text-text-primary',
      )}
    >
      <item.Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className={collapsed ? 'sr-only' : 'truncate'}>{item.label}</span>
    </NavLink>
  )
}

// 뒤로 가기로 돌아오면 보던 위치를 되살린다 (데스크톱은 창, 모바일은 본문이 스크롤된다).
// 위치는 스크롤할 때마다 그 기록 항목의 키로 적어 둔다.
const scrollPositions = new Map<string, { window: number; main: number }>()

function useScrollMemory(mainRef: RefObject<HTMLElement | null>) {
  const location = useLocation()
  const navigationType = useNavigationType()
  const keyRef = useRef(location.key)
  const pathRef = useRef(location.pathname)

  useEffect(() => {
    const main = mainRef.current
    const save = () => scrollPositions.set(keyRef.current, { window: window.scrollY, main: main?.scrollTop ?? 0 })
    window.addEventListener('scroll', save, { passive: true })
    main?.addEventListener('scroll', save, { passive: true })
    return () => {
      window.removeEventListener('scroll', save)
      main?.removeEventListener('scroll', save)
    }
  }, [mainRef])

  useLayoutEffect(() => {
    const previousKey = keyRef.current
    keyRef.current = location.key
    const pathChanged = pathRef.current !== location.pathname
    pathRef.current = location.pathname
    const main = mainRef.current
    if (navigationType === 'POP') {
      const saved = scrollPositions.get(location.key)
      if (!saved) return
      // 자료가 늦게 그려져 높이가 모자라면 잠시 다시 시도한다.
      let tries = 0
      let timer = 0
      const restore = () => {
        window.scrollTo(0, saved.window)
        if (main) main.scrollTop = saved.main
        tries += 1
        const reached = Math.abs(window.scrollY - saved.window) < 2 && (!main || Math.abs(main.scrollTop - saved.main) < 2)
        if (!reached && tries < 20) timer = window.setTimeout(restore, 50)
      }
      restore()
      return () => window.clearTimeout(timer)
    }
    if (navigationType === 'REPLACE') {
      // 같은 화면에서 필터만 바뀐 경우: 위치를 새 기록 항목으로 옮겨 둔다.
      const saved = scrollPositions.get(previousKey)
      if (saved) scrollPositions.set(location.key, saved)
    } else if (pathChanged) {
      window.scrollTo(0, 0)
      if (main) main.scrollTop = 0
    }
    return undefined
  }, [location.key, location.pathname, navigationType, mainRef])
}

export function AppShell() {
  const { pathname } = useLocation()
  const hasWrite = useWriteAccess()
  const mainRef = useRef<HTMLElement>(null)
  useScrollMemory(mainRef)
  const [theme, setTheme] = useState<Theme>(readTheme)
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(readSidebarCollapsed)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    window.localStorage.setItem(THEME_KEY, theme)
  }, [theme])

  useEffect(() => {
    window.localStorage.setItem(SIDEBAR_KEY, sidebarCollapsed ? '1' : '0')
  }, [sidebarCollapsed])

  const themeButton = (className: string) => (
    <button
      type="button"
      aria-label={theme === 'dark' ? '라이트 테마로 전환' : '다크 테마로 전환'}
      onClick={() => setTheme((current) => (current === 'dark' ? 'light' : 'dark'))}
      className={cn('rounded-md border border-border p-1.5 text-text-muted hover:text-text-primary focus-visible:ring-2 focus-visible:ring-ring', className)}
    >
      {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
    </button>
  )

  return (
    <div className="flex h-dvh overflow-hidden bg-bg-base md:h-auto md:min-h-screen md:overflow-visible">
      <aside
        data-collapsed={sidebarCollapsed ? 'true' : 'false'}
        className={cn(
          'sticky top-0 hidden h-screen shrink-0 flex-col border-r border-border-subtle bg-bg-surface py-4 transition-[width] duration-base md:flex',
          sidebarCollapsed ? 'w-14 px-2' : 'w-52 px-3',
        )}
      >
        <div className={cn('flex items-center pb-4', sidebarCollapsed ? 'justify-center' : 'justify-between px-3')}>
          {!sidebarCollapsed && <span className="truncate text-section text-text-primary">MyLedge</span>}
          <button
            type="button"
            aria-label={sidebarCollapsed ? '사이드바 펼치기' : '사이드바 접기'}
            title={sidebarCollapsed ? '사이드바 펼치기' : '사이드바 접기'}
            aria-expanded={!sidebarCollapsed}
            onClick={() => setSidebarCollapsed((current) => !current)}
            className="rounded-md border border-transparent p-1.5 text-text-muted hover:border-border hover:bg-bg-inset hover:text-text-primary focus-visible:ring-2 focus-visible:ring-ring"
          >
            {sidebarCollapsed ? <PanelLeftOpen className="h-4 w-4" aria-hidden="true" /> : <PanelLeftClose className="h-4 w-4" aria-hidden="true" />}
          </button>
        </div>
        <nav aria-label="주 메뉴" className="flex flex-1 flex-col gap-0.5">
          {MAIN_NAV.map((item) => <SideNavLink key={item.path} item={item} collapsed={sidebarCollapsed} />)}
        </nav>
        {themeButton(sidebarCollapsed ? 'self-center' : 'ml-3 self-start')}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden pb-[calc(3.5rem+env(safe-area-inset-bottom))] md:overflow-visible md:pb-0 md:[--page-header-top:2.75rem]">
        <LedgerStatusBar hasWrite={hasWrite} mobileTheme={themeButton('block !p-1')} />
        <main tabIndex={-1} data-transaction-focus-fallback="" ref={mainRef} className="mx-auto w-full max-w-content flex-1 overflow-y-auto px-4 pb-6 md:overflow-visible md:px-6 md:pb-8">
          <TransactionSheetProvider><Outlet /></TransactionSheetProvider>
        </main>
      </div>

      <nav
        aria-label="하단 메뉴"
        className="fixed inset-x-0 bottom-0 z-40 flex h-[calc(3.5rem+env(safe-area-inset-bottom))] border-t border-border-subtle bg-bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        {MAIN_NAV.map((item) => (
          <NavLink key={item.path} to={item.path}
            className={cn('flex flex-1 flex-col items-center justify-center gap-0.5 text-micro font-medium',
              isNavActive(item, pathname) ? 'border-t-2 border-accent font-semibold text-accent' : 'border-t-2 border-transparent text-text-muted')}>
            <item.Icon className="h-5 w-5" aria-hidden="true" />
            {item.label}
          </NavLink>
        ))}
      </nav>

      <Toaster />
    </div>
  )
}
