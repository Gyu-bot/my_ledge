import { useEffect, useRef } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { LogoutButton } from '../features/auth/LogoutButton'
import { useReadHygieneSummary } from '../hooks/useMetrics'
import { cn } from '../lib/utils'
import { InSectionContext } from './headerContext'
import { PageHeader } from './PageHeader'
import type { SectionDefinition } from './navigation'

/** 정리·자료·설정처럼 하위 화면이 있는 메뉴의 틀. 조건은 각 화면의 주소에 남는다. */
export function SectionLayout({ section }: { section: SectionDefinition }) {
  const { pathname } = useLocation()
  const listRef = useRef<HTMLElement>(null)
  const hygiene = useReadHygieneSummary()
  // 대출 연결의 정리 항목은 상환 정보가 빈 계좌 수라서 화면의 거래 목록과 다르다. 메뉴에는 싣지 않는다.
  const countOf = (path: string) => hygiene.data?.data.items.find((item) => item.key !== 'loan_repayment_metadata_missing' && item.route.split('?')[0] === path && item.count > 0)

  useEffect(() => {
    // 좁은 화면에서는 메뉴가 한 줄로 흐른다. 지금 화면의 메뉴가 보이게 한다.
    const list = listRef.current
    const current = list?.querySelector<HTMLElement>('[aria-current="page"]')
    if (!list || !current) return
    list.scrollLeft = current.offsetLeft - list.offsetLeft - 16
  }, [pathname, hygiene.data])

  return (
    <>
      <PageHeader title={section.title} />
      <div className="grid items-start gap-6 xl:grid-cols-[186px_minmax(0,1fr)] xl:gap-8">
        <nav ref={listRef} aria-label={`${section.title} 하위 화면`}
          className="no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4 py-0.5 md:mx-0 md:flex-wrap md:px-0 xl:sticky xl:top-5 xl:grid xl:gap-0.5">
          {section.views.map(({ slug, label }) => {
            const path = `${section.path}/${slug}`
            const count = countOf(path)
            return (
              <NavLink key={slug} to={path} end className={({ isActive }) => cn(
                'flex shrink-0 items-center justify-between gap-2 whitespace-nowrap rounded-md border border-ui-border px-2.5 py-1.5 text-label hover:bg-bg-hover xl:border-0',
                isActive ? 'bg-secondary text-foreground' : 'text-muted-foreground',
              )}>
                {label}
                {count ? <span className="tnum text-micro font-medium" title={`${count.label} ${count.count}${count.unit_label}`}>{count.count.toLocaleString('ko-KR')}</span> : null}
              </NavLink>
            )
          })}
        </nav>
        <div className="min-w-0">
          <InSectionContext.Provider value><Outlet /></InSectionContext.Provider>
          {section.path === '/settings' && <div className="mt-8 border-t border-ui-border pt-4"><LogoutButton /></div>}
        </div>
      </div>
    </>
  )
}
