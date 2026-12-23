import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider, createMemoryRouter } from 'react-router-dom'
import { routes } from '../router'
import { LEGACY_DATA_ROUTES, LEGACY_REDIRECTS } from '../shell/legacyRoutes'

function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return router
}

describe('router — 새 IA + 레거시 redirect', () => {
  it.each([
    ['/', '홈'],
    ['/analysis', '지출 분석'],
    ['/net-worth', '자산·부채'],
    ['/commitments', '약정'],
    ['/ledger', '거래 원장'],
  ])('%s → 페이지 타이틀 "%s"', (path, title) => {
    renderAt(path)
    expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument()
  })

  it.each([
    ['/cleanup/inbox', '정리', '지출 분류', '지출 분류'],
    ['/cleanup/defaults', '정리', '카테고리 기본값', '카테고리 기본값'],
    ['/cleanup/recurring', '정리', '정기 지급 묶음', '정기 지급 묶음'],
    ['/cleanup/transfers', '정리', '이체 목적', '이체 목적'],
    ['/cleanup/one-off', '정리', '일회성 지출', '일회성 지출'],
    ['/cleanup/loans', '정리', '대출 연결', '대출 연결'],
    ['/cleanup/installments', '정리', '할부 연결', '할부 연결'],
    ['/cleanup/assets', '정리', '자산 정보', '자산 정보'],
    ['/records/status', '자료', '자료 현황', '자료 현황'],
    ['/records/import', '자료', '가져오기', '가져오기'],
    ['/records/reference', '자료', '데이터 사전', '데이터 사전'],
    ['/settings/limits', '설정', '한도와 목표', '지출 한도'],
    ['/settings/income', '설정', '들어올 돈', '들어올 돈'],
    ['/settings/rules', '설정', '규칙', '거래처 이름 정리'],
    ['/settings/basis', '설정', '분석 기준', null],
    ['/settings/investments', '설정', '투자 출처', '고른 출처로 본 투자'],
  ])('%s → 메뉴 "%s" 아래 화면 "%s"', (path, menu, title, heading) => {
    renderAt(path)
    expect(screen.getAllByRole('heading', { level: 1 }).map((heading) => heading.textContent)).toEqual([menu])
    // 분석 기준의 첫 제목은 서버가 준 기준 설명에서 오므로 자료 없이는 그리지 않는다.
    if (heading) expect(screen.getByRole('heading', { level: 2, name: heading })).toBeInTheDocument()
    const nav = screen.getByRole('navigation', { name: `${menu} 하위 화면` })
    expect(within(nav).getByRole('link', { name: new RegExp(`^${title}`) })).toHaveAttribute('aria-current', 'page')
  })

  it.each(LEGACY_REDIRECTS.map(({ from, to }) => [from, to]))('레거시 %s → %s redirect', (from, to) => {
    const router = renderAt(from)
    expect(router.state.location.pathname).toBe(to)
  })

  it.each(Object.entries(LEGACY_DATA_ROUTES))('예전 /data/%s → %s, 조건과 위치를 그대로 넘긴다', (slug, to) => {
    const router = renderAt(`/data/${slug}?start=2026-06-01&undecided=1#row`)
    expect(router.state.location).toMatchObject({ pathname: to, search: '?start=2026-06-01&undecided=1', hash: '#row' })
  })

  it('예전 정기 지급 탭 주소는 tab만 빼고 정기 지급 묶음으로 간다', () => {
    const router = renderAt('/data/nature?tab=recurring&edit=7&confirmation=pending')
    expect(router.state.location).toMatchObject({ pathname: '/cleanup/recurring', search: '?edit=7&confirmation=pending' })
  })

  it('예전 설정의 한도 위치 주소는 한도와 목표의 같은 위치로 간다', () => {
    const router = renderAt('/data/settings#spending-limits')
    expect(router.state.location).toMatchObject({ pathname: '/settings/limits', hash: '#spending-limits' })
  })

  it.each(['/data/transactions?view=groups', '/ledger?view=groups'])('예전 거래 그룹 보기 %s도 정기 지급 묶음으로 간다', async (path) => {
    const router = renderAt(path)
    await waitFor(() => expect(router.state.location.pathname).toBe('/cleanup/recurring'))
    expect(router.state.location.search).toBe('')
  })

  it('예전 주소는 모두 지금 있는 화면으로 바로 간다 (다시 넘겨지지 않는다)', () => {
    const targets = [...Object.values(LEGACY_DATA_ROUTES), ...LEGACY_REDIRECTS.map(({ to }) => to)]
    for (const target of targets) {
      expect(target.startsWith('/data')).toBe(false)
      const router = createMemoryRouter(routes, { initialEntries: [target] })
      expect(router.state.location.pathname).toBe(target)
    }
  })

  it.each([
    ['/spending', '/analysis', ''],
    ['/spending?lens=composition', '/analysis', ''],
    ['/spending?lens=merchants', '/analysis', ''],
    ['/spending?lens=calendar', '/analysis', ''],
    ['/spending?lens=trend', '/', ''],
    ['/spending?lens=fixed', '/', ''],
    ['/spending?lens=income', '/', ''],
    ['/spending?lens=composition&category=%EC%83%98%ED%94%8C', '/analysis', '?category=%EC%83%98%ED%94%8C'],
  ])('예전 지출 탭 %s → %s', (from, pathname, search) => {
    const router = renderAt(from)
    expect(router.state.location.pathname).toBe(pathname)
    expect(router.state.location.search).toBe(search)
  })

  it('하위 화면 메뉴를 눌러 옮겨 가고 들어온 조건은 그 화면의 주소에 남는다', () => {
    const router = renderAt('/cleanup/installments?tab=links&linked=unlinked&unconfirmed_only=1')
    const nav = screen.getByRole('navigation', { name: '정리 하위 화면' })
    expect(within(nav).getAllByRole('link')).toHaveLength(8)
    expect(router.state.location.search).toBe('?tab=links&linked=unlinked&unconfirmed_only=1')
    fireEvent.click(within(nav).getByRole('link', { name: '자산 정보' }))
    expect(router.state.location).toMatchObject({ pathname: '/cleanup/assets', search: '' })
  })

  it.each([
    ['/cleanup', '/cleanup/inbox'], ['/records', '/records/status'], ['/settings', '/settings/limits'],
    ['/data', '/cleanup/inbox'], ['/data/unknown', '/'],
  ])('%s → %s', (from, to) => {
    const router = renderAt(from)
    expect(router.state.location.pathname).toBe(to)
  })
})
