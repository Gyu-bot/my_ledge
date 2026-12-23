import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { NavLink, Outlet, useLocation, useNavigationType } from 'react-router-dom'
import { Moon, PanelLeftClose, PanelLeftOpen, Sun } from 'lucide-react'
import { useWriteAccess } from '../hooks/useWriteAccess'
import { cn } from '../lib/utils'
import { Toaster } from '../components/ui/sonner'
import { TransactionSheetProvider } from '../features/transactions/TransactionSheetHost'
import { HeaderStatus } from './HeaderStatus'
import { HeaderStatusContext } from './headerContext'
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

/** 메뉴는 한 벌만 그린다. 좁은 화면은 위쪽 한 줄, 중간은 아이콘만, 넓은 화면은 이름까지. */
function MainNavLink({ item, collapsed }: { item: NavItem; collapsed: boolean }) {
  const { pathname } = useLocation()
  const active = isNavActive(item, pathname)
  return (
    <NavLink
      to={item.path}
      title={item.label}
      className={cn(
        'relative flex shrink-0 items-center gap-2.5 whitespace-nowrap rounded-md px-2.5 py-2 text-body transition-colors duration-fast md:justify-center',
        !collapsed && 'xl:justify-start',
        active ? 'bg-secondary font-semibold text-foreground' : 'text-muted-foreground hover:bg-bg-hover hover:text-foreground',
      )}
    >
      <item.Icon className="size-[18px] shrink-0" aria-hidden="true" />
      <span className={cn(active ? 'md:sr-only' : 'sr-only', !collapsed && 'xl:not-sr-only')}>{item.label}</span>
    </NavLink>
  )
}

// 뒤로 가기로 돌아오면 보던 위치를 되살린다.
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
  const navRef = useRef<HTMLElement>(null)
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

  useEffect(() => {
    const nav = navRef.current
    const current = nav?.querySelector<HTMLElement>('[aria-current="page"]')
    if (nav && current) nav.scrollLeft = current.offsetLeft - nav.offsetLeft - 48
  }, [pathname])

  const footerButton = cn(
    'relative flex shrink-0 items-center gap-2.5 whitespace-nowrap rounded-md px-2.5 py-2 text-body text-muted-foreground hover:bg-bg-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring md:justify-center',
    !sidebarCollapsed && 'xl:justify-start',
  )
  const wideOnly = cn('sr-only', !sidebarCollapsed && 'xl:not-sr-only')
  const nextTheme = theme === 'dark' ? '밝은 화면' : '어두운 화면'
  const collapseLabel = sidebarCollapsed ? '사이드바 펼치기' : '사이드바 접기'

  return (
    <div className="min-h-dvh bg-background md:flex">
      <aside
        data-collapsed={sidebarCollapsed ? 'true' : 'false'}
        className={cn(
          'sticky top-0 z-30 flex shrink-0 items-center gap-1 border-b border-ui-border bg-bg-side px-2.5 py-2 md:h-dvh md:w-14 md:flex-col md:items-stretch md:border-b-0 md:border-r md:px-2 md:py-4',
          !sidebarCollapsed && 'xl:w-[216px] xl:px-2.5',
        )}
      >
        <div className={cn('flex shrink-0 items-center gap-2.5 pr-1 md:justify-center md:pb-3.5 md:pr-0', !sidebarCollapsed && 'xl:justify-start xl:px-2')}>
          <span className="grid size-[26px] shrink-0 place-items-center rounded-md bg-foreground text-label font-bold text-background" aria-hidden="true">L</span>
          <span className={cn('font-semibold', wideOnly)}>My Ledge</span>
        </div>
        <nav ref={navRef} aria-label="주 메뉴" className="no-scrollbar flex min-w-0 flex-1 gap-0.5 overflow-x-auto md:flex-col md:overflow-x-visible md:overflow-y-auto">
          {MAIN_NAV.map((item) => <MainNavLink key={item.path} item={item} collapsed={sidebarCollapsed} />)}
        </nav>
        <button type="button" title={`${nextTheme}으로 바꾸기`} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} className={footerButton}>
          {theme === 'dark' ? <Sun className="size-[18px]" aria-hidden="true" /> : <Moon className="size-[18px]" aria-hidden="true" />}
          <span className={wideOnly}>{nextTheme}</span>
        </button>
        <button type="button" title={collapseLabel} aria-expanded={!sidebarCollapsed}
          onClick={() => setSidebarCollapsed((current) => !current)} className={cn(footerButton, 'hidden xl:flex')}>
          {sidebarCollapsed ? <PanelLeftOpen className="size-[18px]" aria-hidden="true" /> : <PanelLeftClose className="size-[18px]" aria-hidden="true" />}
          <span className={wideOnly}>{collapseLabel}</span>
        </button>
      </aside>

      <main tabIndex={-1} data-transaction-focus-fallback="" ref={mainRef}
        className="mx-auto w-full min-w-0 max-w-content flex-1 px-4 pb-10 pt-5 outline-none md:px-6 md:pb-12 md:pt-7 xl:px-9 xl:pt-8">
        <HeaderStatusContext.Provider value={<HeaderStatus hasWrite={hasWrite} />}>
          <TransactionSheetProvider><Outlet /></TransactionSheetProvider>
        </HeaderStatusContext.Provider>
      </main>

      <Toaster />
    </div>
  )
}
