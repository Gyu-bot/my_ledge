import { useEffect, useRef } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { cn } from '../../lib/utils'

const groups = [
  { label: '거래 원장', views: [['transactions', '거래 원장']] },
  { label: '데이터 정리 센터', views: [
    ['inbox', '분류'], ['nature', '기본값·정기 지급'], ['transfers', '이체 목적'],
    ['one-off', '일회성 지출'], ['loans', '대출'], ['installments', '할부'], ['assets', '자산 메타'],
  ] },
  { label: '수동 업데이트·커버리지 매트릭스', views: [['import', '엑셀 업데이트'], ['status', '자료 범위']] },
  { label: '규칙·설정·데이터 사전', views: [['rules', '규칙'], ['settings', '설정'], ['reference', '데이터 사전']] },
] as const

const tabStyle = 'rounded-md px-2.5 py-1.5 text-center text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'

/** These tabs navigate between real routes. Query parameters belong to each deep link. */
export function DataWorkbenchLayout() {
  const { pathname, search } = useLocation()
  const tabList = useRef<HTMLElement>(null)
  const view = pathname.split('/')[2]
  const selected = groups.find((group) => group.views.some(([slug]) => slug === view))
  useEffect(() => {
    const list = tabList.current
    const activeTab = list?.querySelector('[aria-current="true"]')
    if (!list || !activeTab) return
    const visible = list.getBoundingClientRect()
    const active = activeTab.getBoundingClientRect()
    if (active.left < visible.left) list.scrollLeft += active.left - visible.left - 4
    else if (active.right > visible.right) list.scrollLeft += active.right - visible.right + 4
  }, [selected])

  return <>
    <nav ref={tabList} aria-label="거래·데이터 탭" className="mt-3 flex min-w-0 gap-1 overflow-x-auto rounded-lg border border-ui-border bg-muted p-1">
      {groups.map((group) => (
        <Link key={group.label} to={selected === group ? pathname + search : `/data/${group.views[0][0]}`}
          preventScrollReset aria-current={selected === group ? 'true' : undefined}
          className={cn(tabStyle, 'shrink-0 whitespace-nowrap focus-visible:ring-inset', selected === group ? 'bg-bg-selected text-foreground' : 'text-secondary-foreground hover:bg-card')}
          onClick={selected === group ? (event) => event.preventDefault() : undefined}>
          {group.label}
        </Link>
      ))}
    </nav>
    {selected && selected.views.length > 1 ? (
      <nav aria-label={`${selected.label} 하위 메뉴`} className="mt-2 flex flex-wrap gap-1">
        {selected.views.map(([slug, label]) => (
          <NavLink key={slug} to={`/data/${slug}`} end className={({ isActive }) => cn(tabStyle, 'border',
            isActive ? 'border-accent-border bg-accent-bg text-accent' : 'border-ui-border text-muted-foreground hover:bg-secondary')}>
            {label}
          </NavLink>
        ))}
      </nav>
    ) : null}
    <Outlet />
  </>
}
