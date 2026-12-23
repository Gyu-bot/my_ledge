import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { DataStatusPage } from '../../features/workbench/DataStatusPage'
import { failed, loading, query } from './metricsFixtures'
import { readDataStatusFixture } from './workbenchFixtures'

let statusState: ReturnType<typeof query> | ReturnType<typeof failed> | ReturnType<typeof loading>

vi.mock('../../hooks/useMetrics', () => ({
  useReadDataStatus: () => statusState,
}))

function renderPage() {
  return render(<MemoryRouter><DataStatusPage /></MemoryRouter>)
}

beforeEach(() => {
  statusState = query(readDataStatusFixture())
})

describe('DataStatusPage — 정리 · 자료 현황', () => {
  it('가져온 범위, 거래가 있는 달, 종류별 스냅샷 기준일을 보인다', () => {
    renderPage()
    expect(screen.getByRole('heading', { level: 1, name: '자료 현황' })).toBeInTheDocument()
    expect(screen.getByText(/부터 2026년 8월 14일까지/)).toBeInTheDocument()
    expect(screen.getAllByText('가져온 스냅샷 없음')).toHaveLength(3)
    // 칸 표는 색이 아니라 숫자와 한 문장으로도 읽힌다
    expect(screen.getByRole('img', { name: /거래가 0건인 달 2026년 5월.*일부만 기록된 달 .*2026년 8월/ })).toBeInTheDocument()
    expect(document.body).not.toHaveTextContent(/success|rolled_back|no_transactions/)
  })

  it('자료 공백(거래 0건인 달)과 분류 상태를 고칠 곳과 함께 보인다', () => {
    renderPage()
    expect(screen.getByText(/거래가 0건인 달: 2026년 5월/)).toBeInTheDocument()
    expect(screen.getByText('! 0건')).toBeInTheDocument()
    expect(screen.getByText(/300,000원, 42건, 나간 돈의 10.0%/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '조정 가능성을 정하지 않은 지출 분류하기' })).toHaveAttribute('href', '/cleanup/inbox')
    expect(screen.getByRole('link', { name: '할부인데 할부 계획에 연결하지 않은 지출 연결하기' })).toHaveAttribute('href', '/cleanup/installments?tab=links&linked=unlinked&unconfirmed_only=1')
    expect(screen.getByRole('link', { name: '주기를 정하지 않은 정기 지급 정하기' })).toHaveAttribute('href', '/cleanup/recurring')
    // 남은 것이 없는 항목은 이동 링크가 없다
    expect(screen.queryByRole('link', { name: '대분류가 없는 지출 거래 보기' })).not.toBeInTheDocument()
    const table = screen.getByRole('table', { name: '달별 자료 상태' })
    expect(within(table).getByText('진행 중')).toBeInTheDocument()
    expect(screen.getByText(/원화 외 거래 1건은 합계에서 뺌/)).toBeInTheDocument()
  })

  it('거래가 없으면 가져오기로 안내한다', () => {
    statusState = query(readDataStatusFixture({ transaction_coverage: { transaction_as_of: null } }))
    renderPage()
    expect(screen.getByText(/아직 가져온 거래가 없습니다/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '파일 가져오기' })).toHaveAttribute('href', '/records/import')
  })

  it('읽기 실패와 불러오는 중을 구분한다', () => {
    statusState = failed('401: x')
    const view = renderPage()
    expect(screen.getByText('API 키가 없거나 맞지 않아 자료를 읽지 못했습니다.')).toBeInTheDocument()
    view.unmount()
    statusState = loading()
    renderPage()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })
})
