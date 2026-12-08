import { expectInfoTooltip } from '../expectInfoTooltip'
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { RouterProvider, createMemoryRouter } from 'react-router-dom'
import { AppShell } from '../../shell/AppShell'
import { hygieneFixture, readDataStatusFixture } from '../features/workbenchFixtures'

vi.mock('../../hooks/useMetrics', () => ({
  useReadDataStatus: () => ({ data: readDataStatusFixture() }),
  useReadHygieneSummary: () => ({ data: hygieneFixture() }),
}))

function renderShell(initialPath = '/') {
  localStorage.removeItem('ds-theme')
  localStorage.removeItem('ds-sidebar-collapsed')
  const router = createMemoryRouter(
    [{
      path: '/', element: <AppShell />,
      children: [
        { index: true, element: <div>홈 컨텐츠</div> },
        { path: 'data/inbox', element: <div>인박스 컨텐츠</div> },
        { path: 'data/installments', element: <div>할부 컨텐츠</div> },
      ],
    }],
    { initialEntries: [initialPath] },
  )
  render(<RouterProvider router={router} />)
  return router
}

describe('AppShell', () => {
  it('데스크톱과 모바일에서 동일한 5개 메뉴를 보이고 현재 작업대를 표시한다', () => {
    renderShell('/data/inbox')
    for (const name of ['주 메뉴', '하단 메뉴']) {
      const nav = screen.getByRole('navigation', { name })
      expect(within(nav).getAllByRole('link').map((link) => link.textContent)).toEqual(['홈', '지출 분석', '자산·부채', '약정', '거래·데이터'])
      expect(within(nav).getByRole('link', { name: '거래·데이터' })).toHaveAttribute('aria-current', 'page')
      expect(within(nav).getByRole('link', { name: '거래·데이터' })).toHaveAttribute('href', '/data')
    }
    expect(screen.getByText('인박스 컨텐츠')).toBeInTheDocument()
  })

  it('거래일 · 최신 스냅샷과 상이 · 미정 비중을 팝오버를 열기 전에 보여준다', () => {
    renderShell()
    const bar = screen.getByRole('region', { name: '상단 자료 현황' })
    expect(within(bar).getByText('2026-08-14')).toBeInTheDocument()
    expect(within(bar).getByText('10.0%')).toBeInTheDocument()
    const trigger = within(bar).getByRole('button', { name: /스냅샷 기준일.*2026-07-31.*상이/ })
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(trigger)
    const dates = screen.getByRole('dialog', { name: '종류별 스냅샷 기준일' })
    for (const label of ['자산', '대출', '투자', '보험', '프로필']) expect(within(dates).getByText(label)).toBeInTheDocument()
    expect(within(dates).getByText('2026-06-30')).toBeInTheDocument()
    expect(within(dates).getAllByText('없음')).toHaveLength(3)
  })

  it('정리 배지는 발생한 유형만 세고 팝오버에서 7개 개별 기준과 딥링크를 연다', () => {
    const router = renderShell()
    fireEvent.click(screen.getByRole('button', { name: /정리할 항목.*3개 유형/ }))
    const popup = screen.getByRole('dialog', { name: '정리할 항목' })
    expect(within(popup).getAllByRole('listitem')).toHaveLength(7)
    expect(within(popup).getByRole('link', { name: '데이터 정리 센터 열기 →' })).toHaveAttribute('href', '/data/inbox')
    expect(within(popup).getByText('42 건')).toBeInTheDocument()
    expect(within(popup).getByText('₩300,000')).toBeInTheDocument()
    expect(within(popup).queryByText(/원화 순액/)).not.toBeInTheDocument()
    expectInfoTooltip(within(popup).getByRole('button', { name: '정리할 항목 설명' }), '같은 거래가 여러 유형에 포함될 수 있습니다')
    expect(popup).toBeInTheDocument()
    expectInfoTooltip(within(popup).getByRole('button', { name: '조정 가능성 미정 설명' }), '합성 자료 · 원화 순액')
    expect(within(popup).getAllByText('기준일 2026-08-14')).toHaveLength(7)
    const installment = within(popup).getByRole('link', { name: '할부 연결 미확인' })
    fireEvent.click(installment)
    expect(router.state.location).toMatchObject({ pathname: '/data/installments', search: '?tab=links&linked=unlinked&unconfirmed_only=1' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('API 키가 없어도 가져오기 화면으로 갈 수 있고 읽기 전용임을 알린다', () => {
    renderShell()
    expect(screen.getByText('읽기 전용')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '엑셀 업데이트' })).toHaveAttribute('href', '/data/import')
  })

  it('다크 기본에서 테마를 전환할 수 있다', () => {
    renderShell()
    expect(document.documentElement.dataset.theme).toBe('dark')
    fireEvent.click(screen.getAllByRole('button', { name: '라이트 테마로 전환' })[0])
    expect(document.documentElement.dataset.theme).toBe('light')
  })

  it('왼쪽 사이드바를 접고 펼 수 있으며 상태를 저장한다', () => {
    renderShell()
    const collapse = screen.getByRole('button', { name: '사이드바 접기' })
    expect(collapse).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(collapse)
    const expand = screen.getByRole('button', { name: '사이드바 펼치기' })
    expect(expand).toHaveAttribute('aria-expanded', 'false')
    expect(localStorage.getItem('ds-sidebar-collapsed')).toBe('1')
    expect(within(screen.getByRole('navigation', { name: '주 메뉴' })).getByRole('link', { name: '지출 분석' })).toBeInTheDocument()
    fireEvent.click(expand)
    expect(screen.getByRole('button', { name: '사이드바 접기' })).toHaveAttribute('aria-expanded', 'true')
    expect(localStorage.getItem('ds-sidebar-collapsed')).toBe('0')
  })
})
