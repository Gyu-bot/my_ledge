import { expectInfoTooltip } from '../expectInfoTooltip'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { ReferencePage } from '../../features/data/ReferencePage'
import { projectionFixture } from './projectionFixtures'
import { monthFixture, query } from './metricsFixtures'
import { readDataStatusFixture } from './workbenchFixtures'

let projection = projectionFixture()
let months = [monthFixture('2026-06', 'in_progress')]
beforeEach(() => { projection = projectionFixture(); months = [monthFixture('2026-06', 'in_progress')] })
vi.mock('../../hooks/useMetrics', () => ({
  useMonthProjection: () => query({ data: projection }),
  useMonthlyFlow: () => query({ items: months }),
  useReadDataStatus: () => query(readDataStatusFixture()),
}))
vi.mock('../../hooks/useSchema', () => ({
  useSchemaDocument: () => query({ tables: [{ name: 'transactions', columns: [{ name: 'amount', type: 'INTEGER' }, { name: 'legacy_flag', type: 'BOOLEAN' }] }], views: [
    { name: 'vw_additional_live_view', columns: [{ name: 'extra_column' }], recommended_for_ai: false },
    { name: 'vw_monthly_cashflow', columns: [{ name: 'income_total' }], recommended_for_ai: true },
  ] }),
}))

function renderPage() { render(<MemoryRouter><ReferencePage /></MemoryRouter>) }

describe('ReferencePage current read values', () => {
  it('기록과 추정을 나누고 수집 완전성을 단정하지 않는다', () => {
    renderPage()
    expect(screen.getByText('남은 비율')).toBeInTheDocument()
    expect(screen.getByText('진행 중인 달에는 내지 않음')).toBeInTheDocument()
    expectInfoTooltip(screen.getByRole('button', { name: '월별 현금흐름 설명' }), '달 전체를 덮는 자료도 빠진 거래가 없다는 뜻은 아닙니다')
    expect(screen.getByText('월말 추정 순현금흐름')).toBeInTheDocument()
    expect(screen.getByText(/기록한 값과 따로 줍니다. 2026년 6월, 기준일 2026년 6월 10일/)).toBeInTheDocument()
    expect(screen.getByText('vw_additional_live_view')).toBeInTheDocument()
    expectInfoTooltip(screen.getByRole('button', { name: '함께 보는 화면 설명' }), '가져온 결과와 원본 파일을 견주어 확인하세요')
  })

  it('옛 큐·거래처 평균 대신 현재 분류·비교·약정 화면으로 연결한다', () => {
    renderPage()
    expect(screen.getByRole('link', { name: '지출 분류' })).toHaveAttribute('href', '/cleanup/inbox')
    expect(screen.getByRole('link', { name: '지출 분석' })).toHaveAttribute('href', '/analysis')
    expect(screen.getByRole('link', { name: '약정' })).toHaveAttribute('href', '/commitments')
    expect(screen.getByRole('link', { name: '가져온 결과' })).toHaveAttribute('href', '/records/import')
  })

  it('숫자가 있어도 빠진 구성 요소가 있으면 부분 합계로 표시한다', () => {
    projection = { ...projection, completeness: {
      status: 'known_components_only', status_label: '일부 구성 요소만 반영', full_projection_available: false,
      amount_scope: 'known_components', basis: '합성',
      left_out: [{ component: 'income_source', key: 'income:sample', name: '샘플 수입', reason_code: 'uncertain', reason: '수입 기록이 부족해 반영하지 않았습니다.' }],
    } }
    renderPage()
    expect(screen.getByText('반영 가능한 항목의 부분 합계')).toBeInTheDocument()
    expect(screen.queryByText('월말 추정 순현금흐름')).not.toBeInTheDocument()
    expect(screen.getByText(/전체 추정 아님/)).toBeInTheDocument()
    expect(screen.getByText(/샘플 수입: 수입 기록이 부족해/)).toBeInTheDocument()
  })

  it('끝난 달이 있으면 그 달 값을 앞세우고 남은 비율을 낸다', () => {
    months = [monthFixture('2026-05', 'closed'), monthFixture('2026-06', 'in_progress')]
    renderPage()
    expect(screen.getByText(/2026년 5월 마감 기준입니다/)).toBeInTheDocument()
    expect(screen.queryByText('진행 중인 달에는 내지 않음')).not.toBeInTheDocument()
  })

  it('뷰는 우리말 이름과 열 이름을, 거래 표는 실제로 있는 열만 보인다', () => {
    renderPage()
    expect(screen.getByText('vw_monthly_cashflow')).toBeInTheDocument()
    expect(screen.getByText('income_total')).toBeInTheDocument()
    expect(screen.getByText('먼저 읽기')).toBeInTheDocument()
    expect(screen.getByText('원 단위. 지출은 음수이고 환불은 양수')).toBeInTheDocument()
    expect(screen.queryByText('legacy_flag')).not.toBeInTheDocument()
    expect(screen.queryByText('merchant')).not.toBeInTheDocument()
  })
})
