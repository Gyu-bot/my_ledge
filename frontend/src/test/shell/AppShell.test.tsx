import { expectInfoTooltip } from '../expectInfoTooltip'
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { RouterProvider, createMemoryRouter } from 'react-router-dom'
import { AppShell } from '../../shell/AppShell'
import { SECTIONS } from '../../shell/navigation'
import { PageHeader } from '../../shell/PageHeader'
import { SectionLayout } from '../../shell/SectionLayout'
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
        { index: true, element: <PageHeader title="홈" /> },
        { path: 'cleanup', element: <SectionLayout section={SECTIONS.cleanup} />, children: [
          { path: 'inbox', element: <div>인박스 컨텐츠</div> },
          { path: 'installments', element: <div>할부 컨텐츠</div> },
        ] },
      ],
    }],
    { initialEntries: [initialPath] },
  )
  render(<RouterProvider router={router} />)
  return router
}

describe('AppShell', () => {
  it('메뉴는 여덟 개를 한 벌만 그리고 지금 메뉴를 표시한다', () => {
    renderShell('/cleanup/inbox')
    const nav = screen.getByRole('navigation', { name: '주 메뉴' })
    expect(within(nav).getAllByRole('link').map((link) => link.textContent)).toEqual(['홈', '지출 분석', '자산·부채', '약정', '거래 원장', '정리', '자료', '설정'])
    expect(within(nav).getByRole('link', { name: '정리' })).toHaveAttribute('aria-current', 'page')
    expect(within(nav).getByRole('link', { name: '홈' })).not.toHaveAttribute('aria-current')
    expect(screen.getByRole('heading', { level: 1, name: '정리' })).toBeInTheDocument()
  })

  it('제목 옆에서 거래 기준일을 보이고 펼치면 종류별 기준일과 미정 비중을 보인다', () => {
    renderShell()
    const bar = screen.getByRole('region', { name: '자료 현황' })
    const trigger = within(bar).getByRole('button', { name: '8월 14일까지 기록' })
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(trigger)
    const dates = screen.getByRole('dialog', { name: '어디까지 기록됐나' })
    expect(within(dates).getByText('2026-08-14')).toBeInTheDocument()
    expect(within(dates).getByText('10.0%')).toBeInTheDocument()
    for (const label of ['자산', '대출', '투자', '보험', '프로필']) expect(within(dates).getByText(label)).toBeInTheDocument()
    expect(within(dates).getByText('2026-07-31')).toBeInTheDocument()
    expect(within(dates).getByText('2026-06-30')).toBeInTheDocument()
    expect(within(dates).getAllByText('없음')).toHaveLength(3)
  })

  it('정리할 항목은 발생한 유형만 세고 7개 개별 기준과 딥링크를 연다', () => {
    const router = renderShell()
    fireEvent.click(screen.getByRole('button', { name: '8월 14일까지 기록' }))
    const popup = screen.getByRole('dialog', { name: '어디까지 기록됐나' })
    expect(within(popup).getByText('3개 유형')).toBeInTheDocument()
    expect(within(popup).getAllByRole('listitem')).toHaveLength(7)
    expect(within(popup).getByRole('link', { name: '정리 열기' })).toHaveAttribute('href', '/cleanup/inbox')
    expect(within(popup).getByText('42 건')).toBeInTheDocument()
    expect(within(popup).getByText('300,000원')).toBeInTheDocument()
    expect(within(popup).queryByText(/원화 순액/)).not.toBeInTheDocument()
    expectInfoTooltip(within(popup).getByRole('button', { name: '정리할 항목 설명' }), '같은 거래가 여러 유형에 포함될 수 있습니다')
    expect(popup).toBeInTheDocument()
    expectInfoTooltip(within(popup).getByRole('button', { name: '조정 가능성 미정 설명' }), '합성 자료 · 원화 순액')
    expect(within(popup).getAllByText('기준일 2026-08-14')).toHaveLength(7)
    fireEvent.click(within(popup).getByRole('link', { name: '할부 연결 미확인' }))
    expect(router.state.location).toMatchObject({ pathname: '/cleanup/installments', search: '?tab=links&linked=unlinked&unconfirmed_only=1' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('정리 메뉴 안에서는 항목별 건수를 따로 보이고 합치지 않는다', () => {
    renderShell('/cleanup/inbox')
    const nav = screen.getByRole('navigation', { name: '정리 하위 화면' })
    expect(within(nav).getByRole('link', { name: /지출 분류/ })).toHaveTextContent('지출 분류42')
    expect(within(nav).getByRole('link', { name: /할부 연결/ })).toHaveTextContent('할부 연결2')
    expect(within(nav).getByRole('link', { name: '이체 목적' })).toHaveTextContent('이체 목적')
    expect(within(screen.getByRole('navigation', { name: '주 메뉴' })).getByRole('link', { name: '정리' })).toHaveTextContent('정리')
  })

  it('API 키가 없어도 가져오기 화면으로 갈 수 있고 읽기 전용임을 알린다', () => {
    renderShell()
    expect(screen.getByText('읽기 전용')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '8월 14일까지 기록' }))
    expect(screen.getByRole('link', { name: '엑셀 업데이트' })).toHaveAttribute('href', '/records/import')
  })

  it('다크 기본에서 테마를 전환할 수 있다', () => {
    renderShell()
    expect(document.documentElement.dataset.theme).toBe('dark')
    fireEvent.click(screen.getByRole('button', { name: '밝은 화면' }))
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
