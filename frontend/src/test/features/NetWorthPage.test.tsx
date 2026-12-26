import { selectedInvestments } from './sourcePolicyFixtures'
import { expectInfoTooltip } from '../expectInfoTooltip'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { NetWorthPage } from '../../features/networth/NetWorthPage'
import { assetApi } from '../../api/assets'
import type { EmergencyFundResponse, NetWorthMonthsResponse, NetWorthReconciliationResponse } from '../../types/netWorth'
import { dataStatusFixture } from './metricsFixtures'
import { snapshotSlots } from '../../features/networth/netWorthSeries'
import { emergencyFundFixture, intervalsFixture, netWorthMonthsFixture, reconciliationFixture } from './netWorthFixtures'

// 합성 자료만 사용한다 (공개 저장소).

function query<T>(data: T) {
  return { data, isLoading: false, error: null, refetch: vi.fn() }
}

const state = vi.hoisted(() => ({
  reconciliation: null as unknown,
  reconciliationError: null as Error | null,
  emergency: null as unknown,
  hasWrite: false,
  negativeCompare: false,
  months: null as unknown,
  monthsLoading: false,
  breakdown: null as unknown,
  extraItems: [] as unknown[],
  pairs: [] as Array<{ start_date: string; end_date: string } | null>,
  txParams: [] as unknown[],
}))

vi.mock('../../hooks/useNetWorth', () => ({
  useNetWorthIntervals: () => query(intervalsFixture()),
  useNetWorthMonths: () => state.monthsLoading ? { data: undefined, isLoading: true, error: null, refetch: vi.fn() } : query(state.months as NetWorthMonthsResponse),
  useNetWorthReconciliation: (pair: { start_date: string; end_date: string } | null, enabled = true) => {
    if (!enabled) return { data: undefined, isLoading: false, error: null, refetch: vi.fn() }
    state.pairs.push(pair)
    if (state.reconciliationError) return { data: undefined, isLoading: false, error: state.reconciliationError, refetch: vi.fn() }
    return query(state.reconciliation as NetWorthReconciliationResponse)
  },
  useEmergencyFund: () => query(state.emergency as EmergencyFundResponse),
}))

vi.mock('../../hooks/useMetrics', () => ({
  useDataStatus: () => query(dataStatusFixture()),
  useTransferTransactions: () => query({ total_count: 0, undecided_count: 0, undecided_activity_total: 0, activity_total: 0, items: [] }),
  useMonthlyFlowComparison: () => query(undefined),
  useSpendCube: () => query(undefined),
}))

vi.mock('../../hooks/useTransactions', () => ({
  useTransactionList: (params: unknown) => {
    state.txParams.push(params)
    return query({
      total: 1,
      page: 1,
      per_page: 200,
      items: [{ id: 501, date: '2026-06-25', merchant: '가상회사', amount: 5_000_000, currency: 'KRW', effective_category_major: '급여', effective_category_minor: null, memo: null }],
    })
  },
}))

vi.mock('../../hooks/useWriteAccess', () => ({ useWriteAccess: () => state.hasWrite }))
vi.mock('../../hooks/useAssets', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../hooks/useAssets')>(),
  useAssetSnapshots: () =>
    query({
      items: [{ snapshot_date: '2026-06-07', asset_total: '684000000', liability_total: '263000000', net_worth: '421000000' }],
      asset_items: [
        { id: 1, snapshot_date: '2026-06-07', side: 'asset', category: '자유입출금', product_name: '토스뱅크', amount: '8100000', liquidity_tier: 'immediate', is_cash_equivalent: true, cash_equivalent_effective: true, cash_equivalent_basis: 'manual' },
        { id: 2, snapshot_date: '2026-06-07', side: 'asset', category: '부동산', product_name: '아파트', amount: '650000000', liquidity_tier: null, is_cash_equivalent: null, cash_equivalent_effective: false, cash_equivalent_basis: 'locked_name' },
        ...state.extraItems,
      ],
    }),
  useNetWorthHistory: () =>
    query({ items: [
      { snapshot_date: '2026-05-01', net_worth: '394000000' },
      { snapshot_date: '2026-06-07', net_worth: '421000000' },
    ] }),
  useAssetSnapshotCompare: () =>
    query({
      comparison_mode: 'latest_available_vs_previous_available',
      current: { snapshot_date: '2026-06-07', asset_total: '684000000', liability_total: '263000000', net_worth: state.negativeCompare ? '-300000' : '421000000' },
      baseline: { snapshot_date: '2026-05-01', asset_total: '662000000', liability_total: '268000000', net_worth: state.negativeCompare ? '-6800000' : '394000000' },
      delta: { asset_total: '22000000', liability_total: '-5000000', net_worth: state.negativeCompare ? '6500000' : '27000000', asset_total_pct: 0.033, liability_total_pct: -0.018, net_worth_pct: state.negativeCompare ? -0.956 : 0.0685 },
      comparison_days: 37,
      is_partial: false,
      is_stale: false,
      can_compare: true,
      comparison_label: '이전 스냅샷 대비',
    }),
  useNetWorthBreakdown: () =>
    query(state.breakdown ?? {
      snapshot_date: '2026-06-07',
      asset_total: '684000000',
      negative_asset_excluded_total: '-1200000',
      liability_total: '263000000',
      net_worth: '421000000',
      items: [
        { side: 'asset', category: '부동산', amount: '650000000', ratio: 0.95 },
        { side: 'liability', category: '장기대출', amount: '263000000', ratio: 1 },
      ],
      liability_items: [{ id: 30, category: '장기대출', product_name: '합성 담보대출', amount: '263000000' }],
    }),
  useLoanSummary: () =>
    query({
      snapshot_date: '2026-06-07',
      totals: { principal: '300000000', balance: '263000000' },
      items: [
        {
          id: 1, loan_type: '은행 대출', lender: '국민은행', product_name: '주택담보대출',
          principal: '300000000', balance: '240000000', interest_rate: '3.85',
          monthly_payment: '1420000', repayment_method: 'principal_interest',
          monthly_payment_source: 'estimated_from_linked_transactions', repayment_method_source: 'derived_from_loan_account',
          loan_kind: 'equal_principal_interest', start_date: '2023-01-01', maturity_date: '2053-01-01',
        },
      ],
    }),
  useInsuranceSummary: () =>
    query({
      snapshot_date: '2026-06-07',
      items: [
        { id: 1, snapshot_date: '2026-06-07', insurer: '한화생명', product_name: '종신보험', contract_status: '유지', total_paid: '8400000', contract_date: '2020-05-01', maturity_date: null },
      ],
      monthly_premium_estimate: { period: '2026-05', amount: '214000', assumptions: ['최근 마감월 보험 카테고리 지출 기반'] },
    }),
}))

vi.mock('../../hooks/useSourcePolicy', () => ({
  useSelectedInvestments: () => query(selectedInvestments),
}))

vi.mock('../../hooks/useProfile', () => ({
  useProfile: () =>
    query({
      snapshot_date: '2026-06-07',
      gender: '남',
      age: 34,
      credit_score_kcb: 942,
      credit_score_history: [
        { snapshot_date: '2026-05-01', credit_score_kcb: 931 },
        { snapshot_date: '2026-06-07', credit_score_kcb: 942 },
      ],
    }),
}))

vi.mock('../../hooks/useSettings', () => ({
  useAnalyticsSettings: () =>
    query({
      defaults: {},
      saved: {},
      effective: {
        financial_targets: { emergency_fund_target_months: 4, savings_rate_target: 0.5, debt_strategy_preference: 'avalanche' },
      },
    }),
}))


function LocationProbe() {
  const location = useLocation()
  return <div data-testid="location">{location.pathname}{location.search}</div>
}

function renderPage(path = '/net-worth') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const result = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/net-worth" element={<><NetWorthPage /><LocationProbe /></>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return { ...result, client }
}

function expandReconciliation() {
  const button = screen.queryByRole('button', { name: '대조 상세 보기' })
  if (button) fireEvent.click(button)
}

function equation() {
  expandReconciliation()
  return screen.getByRole('region', { name: '순자산 변동 대조식' })
}

// jsdom has no layout; render the actual Recharts SVG against a measured host.
beforeEach(() => {
  const measure = HTMLElement.prototype.getBoundingClientRect
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return this.classList.contains('recharts-responsive-container') ? new DOMRect(0, 0, 400, 240) : measure.call(this)
  })
})

afterEach(() => vi.restoreAllMocks())

describe('NetWorthPage (재무상태)', () => {
  beforeEach(() => {
    state.reconciliation = reconciliationFixture('complete')
    state.reconciliationError = null
    state.hasWrite = false
    state.emergency = emergencyFundFixture()
    state.months = netWorthMonthsFixture()
    state.monthsLoading = false
    state.breakdown = null
    state.extraItems = []
    state.pairs = []
    state.txParams = []
  })

  it('맨 위 숫자: 순자산·자산(음수 자산 제외 ⓘ)·부채·신용점수를 한 줄에 보인다', () => {
    renderPage()
    expect(screen.getByRole('heading', { level: 1, name: '자산·부채' })).toBeInTheDocument()
    const figures = within(screen.getByLabelText('자산·부채 핵심 지표'))
    expect(figures.getByText('4억 2,100만원')).toBeInTheDocument()
    expect(figures.getByText('6억 8,400만원')).toBeInTheDocument()
    expect(figures.getByText('2억 6,300만원')).toBeInTheDocument()
    expect(figures.getAllByRole('term')).toHaveLength(4)
    expect(screen.getByLabelText('총자산 계산 기준 근거 보기')).toBeInTheDocument()
  })

  it('순자산 그래프를 변화 설명보다 위에 렌더하고 날짜별 값을 표로 제공한다', () => {
    renderPage()
    const trend = screen.getByRole('region', { name: '순자산 기록' })
    expect(trend.querySelector('.recharts-surface')).not.toBeNull()
    fireEvent.click(within(trend).getByText(/^스냅샷별 금액/, { selector: 'summary' }))
    expect(within(trend).getByRole('table', { name: '스냅샷별 금액' })).toHaveTextContent('2026년 5월 1일394,000,000원')
    expect(trend.compareDocumentPosition(screen.getByRole('heading', { name: '왜 달라졌나' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('인라인 유동성 수정은 변경한 필드만 보내고 상태바와 비상금을 무효화한다', async () => {
    state.hasWrite = true
    const patch = vi.spyOn(assetApi, 'patchAssetLiquidity').mockResolvedValue({
      id: 2, product_name: '아파트', category: '부동산', amount: '650000000', side: 'asset',
      liquidity_tier: 'illiquid', is_cash_equivalent: false, snapshot_date: '2026-06-07', cash_equivalent_effective: false, cash_equivalent_basis: 'manual',
    })
    const { client } = renderPage()
    const keys = [['assets', 'snapshots'], ['metrics', 'net-worth', 'emergency-fund'], ['read', 'hygiene-summary'], ['read', 'data-status']]
    for (const key of keys) client.setQueryData(key, { synthetic: true })
    fireEvent.click(screen.getByRole('tab', { name: '쓸 수 있는 때' }))
    fireEvent.click(screen.getByText(/^자산별 유동성 편집/))
    const save = screen.getByRole('button', { name: '아파트 유동성 저장' })
    expect(save).toBeDisabled()
    fireEvent.change(screen.getByRole('combobox', { name: '아파트 유동성 등급' }), { target: { value: 'illiquid' } })
    fireEvent.change(screen.getByRole('combobox', { name: '아파트 현금성 자산' }), { target: { value: 'exclude' } })
    fireEvent.click(save)
    await waitFor(() => expect(patch).toHaveBeenCalledWith(2, { liquidity_tier: 'illiquid', is_cash_equivalent: false }))
    await waitFor(() => {
      for (const key of keys) expect(client.getQueryState(key)?.isInvalidated).toBe(true)
    })
  })

  it('읽기 전용이면 인라인 쓰기 컨트롤을 비활성화한다', () => {
    const patch = vi.spyOn(assetApi, 'patchAssetLiquidity')
    renderPage()
    fireEvent.click(screen.getByRole('tab', { name: '쓸 수 있는 때' }))
    fireEvent.click(screen.getByText(/^자산별 유동성 보기/))
    expect(screen.getByRole('combobox', { name: '아파트 유동성 등급' })).toBeDisabled()
    expect(screen.getByRole('combobox', { name: '아파트 현금성 자산' })).toBeDisabled()
    const save = screen.getByRole('button', { name: '아파트 유동성 저장' })
    expect(save).toBeDisabled()
    fireEvent.click(save)
    expect(patch).not.toHaveBeenCalled()
  })

  it('상세가 닫혀 있어도 대조 보류·잠정·차이·기준일 불일치를 표시한다', () => {
    const data = reconciliationFixture('snapshot_dates_mismatched')
    state.reconciliation = { ...data, items: { ...data.items!, investment_valuation_change_provisional: true, investment_valuation_change_provisional_reason: '합성 잠정 사유 350000원' } }
    renderPage()
    expect(screen.getByRole('button', { name: '대조 상세 보기' })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('region', { name: '순자산 변동 대조식' })).not.toBeInTheDocument()
    expect(screen.getByText('! 스냅샷 날짜가 맞지 않음')).toBeVisible()
    const summary = screen.getByRole('group', { name: '순자산 대조 요약' })
    expect(summary).toHaveTextContent(/설명되지 않는 차이 계산 보류/)
    expect(summary).toHaveTextContent('투자 평가 변동은 잠정값입니다')
    expectInfoTooltip(within(summary).getByRole('button', { name: '투자 평가 변동 잠정 설명' }), '합성 잠정 사유 350,000원')
    expandReconciliation()
    expect(equation()).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: '대조 상세 접기' }))
    expect(summary).toBeVisible()
  })

  it('비교 모드 선택과 비교 메타를 보여준다', () => {
    renderPage()
    expect(screen.getByRole('tablist', { name: '순자산 비교 기준' })).toBeInTheDocument()
    expect(screen.getByText(/2026년 5월 1일보다/)).toBeInTheDocument()
  })

  it('음수 기준 순자산의 개선은 양의 원화 증감만 보여준다', () => {
    state.negativeCompare = true
    try {
      renderPage()
      const kpis = screen.getByLabelText('자산·부채 핵심 지표')
      expect(within(kpis).getByText('-30만원')).toBeVisible()
      expect(within(kpis).getByText('2026년 5월 1일보다 +650만원')).toBeVisible()
      expect(within(kpis).queryByText(/95.6%/)).not.toBeInTheDocument()
    } finally {
      state.negativeCompare = false
    }
  })

  it('신용점수와 대출·투자·보험 탭을 보이고 구간 주소를 유지한다', () => {
    renderPage('/net-worth?start=2026-05-31&end=2026-06-30&tab=loans')
    expect(screen.getByText('신용점수 (KCB)')).toBeInTheDocument()
    expect(screen.getByText('942')).toBeInTheDocument()
    const tabs = screen.getByRole('tablist', { name: '대출·투자·보험' })
    expect(within(tabs).getByRole('tab', { name: '대출' })).toHaveAttribute('aria-selected', 'true')
    fireEvent.click(within(tabs).getByRole('tab', { name: '투자' }))
    expect(screen.getByText('테스트 주식')).toBeInTheDocument()
    expect(screen.getByText(/선택한 출처의 정상 수집 결과가 없어/)).toBeVisible()
    expect(screen.getByTestId('location')).toHaveTextContent('/net-worth?start=2026-05-31&end=2026-06-30&tab=investments')
    fireEvent.click(within(tabs).getByRole('tab', { name: '보험' }))
    expect(screen.getByText('종신보험')).toBeInTheDocument()
    expect(screen.getByLabelText('월 보험료 추정 근거 보기')).toBeInTheDocument()
  })

  it('이자 추정·할부 추정·현재 추정 순자산 같은 기록 밖 값은 두지 않는다', () => {
    renderPage('/net-worth?tab=loans')
    expect(screen.queryByText(/월 이자 추정/)).not.toBeInTheDocument()
    expect(screen.queryByText('할부 남은 돈')).not.toBeInTheDocument()
    expect(screen.queryByText(/현재 추정 순자산/)).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: '달마다 갚은 기록 보기' })).toHaveAttribute('href', '/commitments?kind=loan')
  })

  it('음수 제외 합계를 부호와 계산 기준으로 설명한다', () => {
    renderPage()
    fireEvent.click(screen.getByLabelText('총자산 계산 기준 근거 보기'))
    expect(screen.getByText('-1,200,000원')).toBeInTheDocument()
    expect(screen.getByText('0원 이상 자산 − 부채')).toBeInTheDocument()
  })

  it('스냅샷 날짜를 종류마다 따로 보인다', () => {
    renderPage()
    expandReconciliation()
    const list = screen.getByRole('list', { name: '종류별 스냅샷 날짜' })
    expect(within(list).getByText('자산(순자산)')).toBeInTheDocument()
    expect(within(list).getByText('4개')).toBeInTheDocument() // 대출 날짜 4개
    expect(within(list).getAllByText('최근 2026년 6월 30일').length).toBe(4)
    expect(within(list).getByText('최근 없음')).toBeInTheDocument() // 프로필
  })

  it('완료된 구간: 대조식의 값이 응답 그대로이고 더하면 순자산 변동과 같다', () => {
    renderPage()
    expect(state.pairs[state.pairs.length - 1]).toEqual({ start_date: '2026-05-31', end_date: '2026-06-30' }) // 기본값: 가장 최근 마감월
    expect(within(screen.getByRole('group', { name: '대조 상태' })).getByText(/대조 완료/)).toBeInTheDocument()
    const eq = equation()
    expect(within(eq).getByText('+3,500,000원')).toBeInTheDocument()
    expect(within(eq).getByText('+2,000,000원')).toBeInTheDocument()
    expect(within(eq).getByText('+600,000원')).toBeInTheDocument()
    expect(within(eq).getByText('+700,000원')).toBeInTheDocument()
    expect(within(eq).getByText('+200,000원')).toBeInTheDocument()
    expectInfoTooltip(within(eq).getByRole('button', { name: '순자산 변동 대조식 설명' }), '네 항목을 더하면 순자산 변동과 같습니다.')
    expectInfoTooltip(within(eq).getByRole('button', { name: '투자 평가 변동 설명' }), '시세를 따로 조회하지 않고 스냅샷 값만 씁니다.')
    expect(within(eq).getByText(/평가액 변화 \+1,700,000원 − 투자 이체 \+1,000,000원/)).toBeInTheDocument()
    // 구간 규칙: 시작 스냅샷 다음 날부터 끝 스냅샷일까지
    expect(screen.getByText('2026년 6월 1일 ~ 2026년 6월 30일')).toBeInTheDocument()
    expectInfoTooltip(screen.getByRole('button', { name: '구간의 거래 설명' }), /시작 스냅샷일\(2026년 5월 31일\)의 거래는 시작 잔액에 이미 들어 있어 빼고/)
  })

  it('분류가 덜 된 구간: 이유와 이체 미정 비중, 이체 목적 화면으로 가는 링크(구간을 기간으로)', () => {
    state.reconciliation = reconciliationFixture('incomplete_classification')
    renderPage()
    expect(within(screen.getByRole('group', { name: '대조 상태' })).getByText(/분류가 덜 됨/)).toBeInTheDocument()
    expect(screen.getByText(/목적이 정해지지 않은 이체가 이체 금액의 9.1%입니다/)).toBeInTheDocument()
    expandReconciliation()
    const link = screen.getByRole('link', { name: '이체 목적 정하기' })
    expect(link).toHaveAttribute('href', '/cleanup/transfers?start=2026-06-01&end=2026-06-30&undecided=1&from=2026-05-31%7E2026-06-30')
    expect(within(equation()).getByText('-100,000원')).toBeInTheDocument()
  })

  it('거래가 구간을 덮지 않는 구간: 설명되지 않는 차이는 계산 보류이고 이유를 보인다', () => {
    state.reconciliation = reconciliationFixture('transactions_not_covered')
    renderPage()
    expect(within(screen.getByRole('group', { name: '대조 상태' })).getByText(/거래가 구간을 덮지 않음/)).toBeInTheDocument()
    expect(screen.getByText(/거래 기록이 2026년 6월 10일부터 있어 구간 첫날\(2026년 6월 1일\)을 덮지 않습니다/)).toBeInTheDocument()
    const eq = equation()
    expect(within(eq).getByText('계산 보류')).toBeInTheDocument()
    expect(within(eq).getByText(/거래 기록이 구간을 덮지 않아 계산하지 않았습니다/)).toBeInTheDocument()
    expect(within(eq).getByText('+2,000,000원')).toBeInTheDocument() // 남은 돈은 부분 근거로 보인다
    expect(within(eq).queryByText(/네 항목을 더하면/)).not.toBeInTheDocument()
  })

  it('종류별 스냅샷 날짜가 맞지 않는 구간: 대출 항목과 차이는 보류, 날짜를 맞추지 않는다', () => {
    state.reconciliation = reconciliationFixture('snapshot_dates_mismatched')
    renderPage()
    expect(within(screen.getByRole('group', { name: '대조 상태' })).getByText(/스냅샷 날짜가 맞지 않음/)).toBeInTheDocument()
    expect(screen.getByText(/대출 스냅샷 날짜가 구간과 다릅니다. 시작일\(2026년 5월 31일\)에는 2026년 5월 15일/)).toBeInTheDocument()
    const eq = equation()
    expect(within(eq).getAllByText('계산 보류')).toHaveLength(2)
    expect(within(eq).getByText('보류 이유: 대출 스냅샷 날짜가 구간과 맞지 않아 계산하지 않았습니다.')).toBeInTheDocument()
    const table = screen.getByRole('table', { name: '스냅샷 종류별 날짜와 값' })
    expect(within(table).getByText('날짜가 맞지 않음')).toBeInTheDocument()
    expect(within(table).getByText('2026년 5월 15일')).toBeInTheDocument()
  })

  it('날짜가 일치해도 투자 값이 빠지면 차이를 보류하고 확인된 합계와 대출 감소는 보여준다', () => {
    state.reconciliation = reconciliationFixture('incomplete_snapshot_values')
    renderPage()

    const status = screen.getByRole('group', { name: '대조 상태' })
    expect(within(status).getByText(/스냅샷 값 누락/)).toBeInTheDocument()
    const eq = equation()
    expect(within(eq).getAllByText('계산 보류')).toHaveLength(2)
    expect(within(eq).getByText(/투자 스냅샷에 값이 비어 있는 항목/)).toBeInTheDocument()
    expect(within(eq).getByText(/대출 잔액 또는 투자 평가액이 누락되어/)).toBeInTheDocument()
    expect(within(eq).getByText('+600,000원')).toBeInTheDocument()
    const table = screen.getByRole('table', { name: '스냅샷 종류별 날짜와 값' })
    expect(within(table).getByText(/확인된 값 합계 0원/)).toBeInTheDocument()
    expect(within(table).getByText('20,000,000원')).toBeInTheDocument()
  })

  it('스냅샷 쌍이 없으면 그 상태와 이유만 보인다', () => {
    state.reconciliation = reconciliationFixture('no_snapshot_pair')
    renderPage()
    expect(within(screen.getByRole('group', { name: '대조 상태' })).getByText(/스냅샷 쌍 없음/)).toBeInTheDocument()
    expect(screen.getByText(/자산 스냅샷 날짜가 3개뿐이라|자산 스냅샷 날짜가 두 개 이상/)).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: '순자산 변동 대조식' })).not.toBeInTheDocument()
  })

  it('구간 목록에서 다른 구간을 고르면 주소와 대조가 그 구간으로 바뀐다', () => {
    renderPage()
    expandReconciliation()
    const list = screen.getByRole('list', { name: '스냅샷 구간 목록' })
    expect(within(list).getByText(/설명되지 않는 차이 계산 보류/)).toBeInTheDocument()
    fireEvent.click(within(list).getByText(/^2026년 4월 30일부터 2026년 5월 31일까지/))
    expect(screen.getByTestId('location')).toHaveTextContent('/net-worth?start=2026-04-30&end=2026-05-31')
    expect(state.pairs[state.pairs.length - 1]).toEqual({ start_date: '2026-04-30', end_date: '2026-05-31' })
  })

  it('달을 고르면 그 달의 스냅샷 날짜로 대조하고, 묶인 달과 월말에서 먼 스냅샷을 알린다', () => {
    renderPage('/net-worth?start=2026-04-15&end=2026-05-31&tab=loans')
    const region = within(screen.getByRole('region', { name: '왜 달라졌나' }))
    const chips = within(region.getByRole('group', { name: '달 고르기' }))
    // 스냅샷 구간을 보는 동안에는 눌린 달이 없고, 무엇을 보는지 적는다
    expect(chips.queryByRole('button', { pressed: true })).not.toBeInTheDocument()
    expect(region.getByText('스냅샷 구간', { selector: 'strong' })).toBeInTheDocument()
    expect(region.getByText(/순자산 기록에서 고른 스냅샷 구간입니다/)).toBeInTheDocument()
    expect(chips.getAllByRole('button').map((chip) => chip.textContent)).toEqual(['2~3월', '4월', '5월', '6월'])
    fireEvent.click(chips.getByRole('button', { name: /^2026년 2~3월/ }))
    expect(screen.getByTestId('location')).toHaveTextContent('/net-worth?tab=loans&month=2026-03')
    expect(state.pairs[state.pairs.length - 1]).toEqual({ start_date: '2026-01-20', end_date: '2026-03-31' })
    expect(chips.getByRole('button', { pressed: true })).toHaveTextContent('2~3월')
    expect(region.getByText('! 시작 스냅샷(2026년 1월 20일)이 월말보다 11일 앞입니다.')).toBeInTheDocument()
  })

  it('스냅샷 구간을 고르면 주소의 달을 지우고, 날짜가 같은 달이면 그 달로 표시한다', () => {
    renderPage('/net-worth?month=2026-04')
    expandReconciliation()
    fireEvent.click(within(screen.getByRole('list', { name: '스냅샷 구간 목록' })).getByText(/^2026년 4월 30일부터/))
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/net-worth\?start=2026-04-30&end=2026-05-31$/)
    expect(within(screen.getByRole('group', { name: '달 고르기' })).getByRole('button', { pressed: true })).toHaveTextContent('5월')
  })

  it('고를 수 없는 달이 적힌 주소는 가장 최근 달을 보이고 알린다', () => {
    renderPage('/net-worth?month=2026-07')
    expect(screen.getByText('주소에 적힌 달은 고를 수 없어 가장 최근 달을 보입니다.')).toBeInTheDocument()
    expect(state.pairs[0]).toEqual({ start_date: '2026-05-31', end_date: '2026-06-30' })
  })

  it('고를 달이 없으면 최근 스냅샷 구간을 보이고 이유를 적는다', () => {
    state.months = { ...netWorthMonthsFixture(), months: [] }
    renderPage()
    expect(screen.queryByRole('group', { name: '달 고르기' })).not.toBeInTheDocument()
    expect(screen.getByText(/견줄 스냅샷이 두 달 이상 없어, 최근 스냅샷 구간을 보입니다/)).toBeInTheDocument()
    expect(state.pairs[0]).toBeNull()
  })

  it('고를 달을 읽는 동안에는 다른 구간을 먼저 보이지 않는다', () => {
    state.monthsLoading = true
    renderPage()
    expect(state.pairs).toEqual([])
    expect(screen.queryByText('데이터를 불러오지 못했습니다')).not.toBeInTheDocument()
  })

  it('가진 것·갚을 것·순자산을 같은 눈금으로 보이고, 큰 항목과 막대에 없는 항목을 적는다', () => {
    const item = (id: number, category: string, product_name: string, amount: string) => ({ id, snapshot_date: '2026-06-07', side: 'asset', category, product_name, amount, liquidity_tier: null, is_cash_equivalent: null, cash_equivalent_effective: false, cash_equivalent_basis: 'unknown' })
    state.extraItems = [
      ...[5, 4, 3, 2, 1].map((n) => item(10 + n, '예금', `합성 예금 ${n}`, String(n * 100_000))),
      item(20, '자유입출금', '합성 마이너스 통장', '-1200000'), item(21, '예금', '합성 빈 통장', '0'),
    ]
    renderPage()
    const region = within(screen.getByRole('region', { name: '가진 것과 갚을 것' }))
    const sizes = within(region.getByRole('table', { name: '가진 것과 갚을 것', hidden: true }))
    expect(sizes.getAllByRole('row', { hidden: true }).slice(1).map((line) => line.textContent)).toEqual(['가진 것684,000,000원', '갚을 것263,000,000원', '순자산421,000,000원'])
    const owned = region.getByRole('list', { name: '가진 것 가운데 큰 항목' })
    expect(within(owned).getAllByRole('listitem').map((row) => row.textContent)).toEqual([
      '아파트부동산650,000,000원', '토스뱅크자유입출금8,100,000원', '합성 예금 5예금500,000원', '합성 예금 4예금400,000원', '합성 예금 3예금300,000원', '그 밖의 2개300,000원'])
    fireEvent.click(region.getByRole('button', { name: '가진 것 가운데 큰 항목 모두 보기' }))
    expect(within(owned).getAllByRole('listitem')).toHaveLength(7)
    expect(region.getByRole('list', { name: '갚을 것 가운데 큰 항목' })).toHaveTextContent('합성 담보대출장기대출263,000,000원')
    const missing = region.getByRole('list', { name: '막대에 없는 항목' })
    expect(missing).toHaveTextContent('마이너스로 적힌 자산 -1,200,000원은 가진 것에 넣지 않았습니다: 합성 마이너스 통장.')
    expect(missing).toHaveTextContent('금액이 0원이거나 비어 있는 항목 1개는 막대가 없습니다: 합성 빈 통장.')
  })

  it('마이너스로 적힌 부채가 있어도 항목 막대가 눈금을 넘지 않는다', () => {
    const debt = (id: number, amount: string) => ({ id, category: '장기대출', product_name: `합성 대출 ${id}`, amount })
    state.breakdown = { snapshot_date: '2026-06-20', asset_total: '40', negative_asset_excluded_total: '0', liability_total: '40', net_worth: '0', items: [], liability_items: [debt(31, '50'), debt(32, '-10')] }
    renderPage()
    const list = screen.getByRole('list', { name: '갚을 것 가운데 큰 항목' })
    expect(list.querySelector('i')).toHaveStyle({ width: '100%' })
    expect(screen.getByRole('list', { name: '막대에 없는 항목' })).toHaveTextContent('마이너스로 적힌 부채는 막대가 없습니다: 합성 대출 32.')
  })

  it('위 요약과 스냅샷 날짜가 다르면 카드가 밝힌다', () => {
    state.breakdown = { snapshot_date: '2026-06-20', asset_total: '100', negative_asset_excluded_total: '0', liability_total: '50', net_worth: '50', items: [], liability_items: [] }
    renderPage()
    expect(screen.getByRole('region', { name: '가진 것과 갚을 것' })).toHaveTextContent('2026년 6월 20일 스냅샷 (가장 최근). 위 요약은 2026년 6월 7일 기준입니다.')
  })

  it.each([
    ['50000', '0', '50000', ['50,000원', '0원', '50,000원']],
    ['0', '30000', '-30000', ['0원', '30,000원', '-30,000원']],
    ['55000', '55000', '0', ['55,000원', '55,000원', '0원']],
  ])('0원인 막대가 있어도 그래프의 금액이 제 줄에 붙는다 (%s, %s)', (asset_total, liability_total, net_worth, expected) => {
    state.breakdown = { snapshot_date: '2026-06-20', asset_total, negative_asset_excluded_total: '0', liability_total, net_worth, items: [], liability_items: [] }
    renderPage()
    const chart = screen.getByRole('table', { name: '가진 것과 갚을 것', hidden: true }).closest('details')!.parentElement!
    const labels = [...chart.querySelectorAll('.recharts-label-list text')].sort((a, b) => Number(a.getAttribute('y')) - Number(b.getAttribute('y')))
    expect(labels.map((label) => label.textContent)).toEqual(expected)
  })

  it('갚을 것이 더 많으면 순자산을 음수로 적고 막대의 뜻을 알린다', () => {
    state.breakdown = { snapshot_date: '2026-06-07', asset_total: '100', negative_asset_excluded_total: '0', liability_total: '250', net_worth: '-150', items: [], liability_items: [] }
    renderPage()
    const region = screen.getByRole('region', { name: '가진 것과 갚을 것' })
    expect(region).toHaveTextContent('순자산-150원')
    expect(region).toHaveTextContent('순자산 막대는 모자라는 만큼입니다')
  })

  it('목록은 펼칠 때만 보이고 펼친 상태가 주소에 남는다', () => {
    renderPage()
    expect(screen.queryByRole('list', { name: '대출 목록' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '대출·투자·보험 목록 보기' }))
    expect(screen.getByRole('list', { name: '대출 목록' })).toBeInTheDocument()
    expect(screen.getByTestId('location')).toHaveTextContent('/net-worth?tab=loans')
    fireEvent.click(screen.getByRole('button', { name: '대출·투자·보험 목록 접기' }))
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/net-worth$/)
  })

  it('주소의 구간을 그대로 읽는다 (이체 목적 화면에서 돌아올 때)', () => {
    renderPage('/net-worth?start=2026-04-30&end=2026-05-31')
    expect(state.pairs[0]).toEqual({ start_date: '2026-04-30', end_date: '2026-05-31' })
  })

  it('주소의 날짜가 스냅샷이 아니면(422) 쉬운 말로 알리고 최근 구간으로 돌아갈 수 있다', () => {
    state.reconciliationError = new Error('422: bad')
    renderPage('/net-worth?start=2026-04-01&end=2026-05-31')
    expect(screen.getByText('주소에 적힌 날짜가 자산 스냅샷 날짜가 아니거나 순서가 바뀌었습니다.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '최근 달 보기' }))
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/net-worth$/)
  })

  it('대조 조회 실패는 오류 상태로 보인다', () => {
    state.reconciliationError = new Error('503: db')
    renderPage()
    expect(screen.getByText('데이터베이스 조회가 실패했습니다. 잠시 뒤 다시 시도해 주세요.')).toBeInTheDocument()
  })

  it('남은 돈을 누르면 같은 자리에서 산식과 구간 거래가 열린다', () => {
    renderPage()
    expandReconciliation()
    fireEvent.click(screen.getByRole('button', { name: '남은 돈 (들어온 돈 − 나간 돈) 근거와 거래 열기' }))
    const panel = screen.getByRole('region', { name: '남은 돈 근거' })
    expect(within(panel).getByText('5,000,000원 − 3,000,000원 = +2,000,000원')).toBeInTheDocument()
    fireEvent.click(within(panel).getByRole('button', { name: /수입 내역 열기/ }))
    const income = screen.getByRole('region', { name: '수입 근거' })
    expect(within(income).getByText('가상회사')).toBeInTheDocument()
    expect(state.txParams).toContainEqual(expect.objectContaining({ flow_row: 'income_undetermined', start_date: '2026-06-01', end_date: '2026-06-30' }))
  })

  it('나간 돈은 흐름표 줄을 골라 구간 거래를 연다', () => {
    renderPage()
    expandReconciliation()
    fireEvent.click(screen.getByRole('button', { name: '남은 돈 (들어온 돈 − 나간 돈) 근거와 거래 열기' }))
    fireEvent.click(screen.getByRole('button', { name: /나간 돈 내역 열기/ }))
    const panel = screen.getByRole('region', { name: '나간 돈 근거' })
    fireEvent.click(within(panel).getByRole('button', { name: '약정 지급, 대출 원리금' }))
    expect(state.txParams).toContainEqual(expect.objectContaining({ flow_row: 'committed_loan', start_date: '2026-06-01', end_date: '2026-06-30' }))
  })

  it('비상금 개월 수: 식, 기준 기간, 미정 비중, 조언이 아니라는 문장', () => {
    renderPage()
    expect(screen.getByRole('group', { name: '꼭 나가는 돈으로 나누면' })).toHaveTextContent('2.5개월치')
    expect(screen.getByRole('group', { name: '일회성을 뺀 평소 지출로 나누면' })).toHaveTextContent('1.9개월치')
    expect(screen.getByText('4,000,000원')).toBeInTheDocument()
    // 조언이 아니라는 말은 도움말에 숨기지 않고 늘 보인다
    expect(screen.getByText(/조언이 아닙니다/)).toBeVisible()
    expectInfoTooltip(screen.getByRole('button', { name: '현금으로 버틸 수 있는 달 설명' }), '같은 현금성 자산을 한 달 보호 지급으로 나눈 값과')
    expectInfoTooltip(screen.getByRole('button', { name: '한 달 보호 지급 설명' }), /2026년 2월 ~ 2026년 6월 마감월 5개의 중앙값/)
    expect(screen.getByText('8.0%')).toBeInTheDocument()
    expect(screen.getByText(/분류 결과에 따라 월 보호 지급과 비상금 개월 수가 달라질 수 있습니다/)).toBeInTheDocument()
    expect(screen.queryByText(/비상금 확보/)).not.toBeInTheDocument() // 예전 값(liquidity-health)은 쓰지 않는다
  })

  it('비상금 미정 비중이 0이어도 미정 거래 건수와 분류 링크를 보여준다', () => {
    state.emergency = emergencyFundFixture({
      adjustability_undecided_share: 0,
      adjustability_undecided_transaction_count: 2,
      monthly_adjustability_undecided_outflow: 0,
    })
    renderPage()
    expect(screen.getByText(/조정 가능성이 미정인 지출 거래가 2건 있습니다/)).toBeInTheDocument()
    const card = screen.getByRole('region', { name: '현금으로 버틸 수 있는 달' })
    expect(within(card).getByRole('link', { name: '분류하기' })).toHaveAttribute('href', '/cleanup/inbox')
  })

  it('비상금 기준 기간이 없으면 계산 보류와 이유', () => {
    state.emergency = emergencyFundFixture({ status: 'no_baseline', emergency_fund_months: null, ongoing_fund_months: null, monthly_ongoing_outflow: null, monthly_protected_outflow: null, adjustability_undecided_share: null, cash_like_name_rule_total: 0, baseline: { ...emergencyFundFixture().baseline, periods: [], month_count: 0, status: 'none' } })
    renderPage()
    for (const name of ['꼭 나가는 돈으로 나누면', '일회성을 뺀 평소 지출로 나누면']) expect(screen.getByRole('group', { name })).toHaveTextContent('계산 보류')
    expect(screen.getByText(/기준으로 사용할 마감월이 없어/)).toBeInTheDocument()
    expect(screen.getByText('! 개월 수 산정 보류')).toBeInTheDocument()
  })

  it('보호 지급만 0원이면 그 기준만 보류하고 평소 지출 기준은 보인다', () => {
    state.emergency = emergencyFundFixture({ status: 'no_baseline', emergency_fund_months: null, monthly_protected_outflow: 0, ongoing_fund_months: 7.5, monthly_ongoing_outflow: 100 })
    renderPage()
    expect(screen.getByRole('group', { name: '일회성을 뺀 평소 지출로 나누면' })).toHaveTextContent('7.5개월치')
    expect(screen.getByText('! 보호 지급 기준만 보류')).toBeInTheDocument()
    expect(screen.getByText(/꼭 나가는 돈으로 나눈 개월 수를 계산할 수 없습니다/)).toBeInTheDocument()
  })
})


it('투자 평가 변동의 잠정 사유·서버 비중·대조 완료의 한계를 함께 보인다', () => {
  const data = reconciliationFixture()
  state.reconciliation = { ...data, status_note: '합성 안내: 계산 완료가 차이의 해소를 뜻하지 않습니다.', items: {
    ...data.items!, investment_valuation_change_provisional: true,
    investment_valuation_change_provisional_reason: '목적 미정 이체의 분류 후 투자 변동이 달라질 수 있습니다.',
    unexplained_share_of_change: -1.2345,
  } }
  renderPage()
  expandReconciliation()
  expect(screen.getByText('투자 평가 변동, 잠정')).toBeInTheDocument()
  expect(screen.getByText('투자 평가 변동은 잠정값입니다')).toBeInTheDocument()
  expectInfoTooltip(screen.getByRole('button', { name: '투자 평가 변동 잠정 설명' }), '목적 미정 이체의 분류 후 투자 변동이 달라질 수 있습니다.')
  expect(screen.getByText(/순자산 변동 절댓값 대비.*-123.4%/)).toBeInTheDocument()
  expect(screen.queryByText('합성 안내: 계산 완료가 차이의 해소를 뜻하지 않습니다.')).not.toBeInTheDocument()
  expectInfoTooltip(screen.getByRole('button', { name: '왜 달라졌나 설명' }), '합성 안내: 계산 완료가 차이의 해소를 뜻하지 않습니다.')
})

it('순자산 변동이 0이면 비중을 새로 계산하지 않고 보류 사유를 표시한다', () => {
  const data = reconciliationFixture()
  state.reconciliation = { ...data, items: { ...data.items!, net_worth_change: 0, unexplained_share_of_change: null, unexplained_share_withheld_reason: 'net_worth_change_zero' } }
  renderPage()
  expandReconciliation()
  expect(screen.getByText(/순자산 변동이 0원이어서 비중을 내지 않습니다/)).toBeInTheDocument()
})

describe('새 그림의 규칙', () => {
  beforeEach(() => {
    state.reconciliation = reconciliationFixture('complete')
    state.reconciliationError = null
    state.emergency = emergencyFundFixture()
  })

  it('스냅샷이 없는 달은 값 없는 자리로 두고 앞뒤 값으로 잇지 않는다', () => {
    const slots = snapshotSlots(
      [{ snapshot_date: '2026-06-30', net_worth: '300' }, { snapshot_date: '2026-04-30', net_worth: '100' }],
      [{ snapshot_date: '2026-04-30', asset_total: '150', liability_total: '50', net_worth: '100' }],
    )
    expect(slots.map((slot) => [slot.key, slot.net, slot.assets, slot.debts])).toEqual([
      ['2026-04-30', 100, 150, -50], ['2026-05', null, null, null], ['2026-06-30', 300, null, null],
    ])
  })

  it('카드 대금은 옮긴 돈에서 빼고 따로 적으며, 나머지를 더하면 남은 돈이 된다', () => {
    const data = reconciliationFixture()
    state.reconciliation = { ...data, transfers: { ...data.transfers!, card_payment_net: -900_000, transfer_net: data.transfers!.transfer_net - 900_000 } }
    renderPage()
    const region = screen.getByRole('region', { name: '왜 달라졌나' })
    const terms = within(region).getAllByRole('term').map((term) => `${term.textContent} ${term.nextElementSibling?.textContent}`)
    expect(terms).toEqual(['투자·저축 1,500,000원', '옮기지 않고 남음 500,000원', '이미 지출로 센 카드 대금 900,000원'])
  })

  it('대출 원금 상환은 양쪽 거래가 있어 순액이 0이어도 상환액으로 한 번 적고, 더하면 남은 돈이 된다', () => {
    const data = reconciliationFixture()
    state.reconciliation = {
      ...data,
      transfers: { ...data.transfers!, loan_principal_net: 0, loan_principal_sent_total: 300_000, loan_principal_received_total: 300_000, loan_principal_amount: 300_000 },
    }
    renderPage()
    const region = screen.getByRole('region', { name: '왜 달라졌나' })
    const terms = within(region).getAllByRole('term').map((term) => `${term.textContent} ${term.nextElementSibling?.textContent}`)
    expect(terms).toEqual(['투자·저축 1,500,000원', '대출 원금 상환 300,000원', '옮기지 않고 남음 200,000원'])
    fireEvent.click(screen.getByRole('button', { name: /대조 상세 보기/ }))
    const transfers = within(screen.getByRole('region', { name: '남은 돈의 행방' }))
    expect(transfers.getByText(/상환액 300,000원: 보낸 쪽 300,000원, 받은 쪽 300,000원 중 큰 값/)).toBeInTheDocument()
    expect(transfers.getByText('대출 원금 상환 (이체 순액)').closest('li')).toHaveTextContent('0원')
  })

  it('한쪽 거래만 상환으로 정하면 그 금액이 상환액이고, 옮기지 않은 돈은 그만큼 준다', () => {
    const data = reconciliationFixture()
    state.reconciliation = {
      ...data,
      transfers: { ...data.transfers!, transfer_net: data.transfers!.transfer_net - 200_000, loan_principal_net: -200_000, loan_principal_sent_total: 200_000, loan_principal_received_total: 0, loan_principal_amount: 200_000 },
    }
    renderPage()
    const region = screen.getByRole('region', { name: '왜 달라졌나' })
    const terms = within(region).getAllByRole('term').map((term) => `${term.textContent} ${term.nextElementSibling?.textContent}`)
    expect(terms).toEqual(['투자·저축 1,500,000원', '대출 원금 상환 200,000원', '옮기지 않고 남음 300,000원'])
  })

  it.each([
    { name: '받은 쪽만 정하고 보낸 쪽은 미정', net: 200_000, undecided: -200_000, internal: 0, remaining: '100,000원', text: /최대 200,000원 적습니다/, onlyUndecided: true },
    { name: '보낸 쪽만 정하고 받은 쪽은 미정', net: -200_000, undecided: 200_000, internal: 0, remaining: '500,000원', text: /최대 200,000원 많습니다/, onlyUndecided: true },
    { name: '남음이 0원으로 계산될 때', net: 250_000, undecided: -250_000, internal: 0, remaining: '0원', text: /최대 250,000원 적습니다/, onlyUndecided: true },
    { name: '받은 쪽만 정하고 보낸 쪽은 계좌 간 이동', net: 200_000, undecided: 0, internal: -200_000, remaining: '100,000원', text: /최대 200,000원 적습니다/, onlyUndecided: false },
  ])('$name: 같은 상환이 두 번 빠질 수 있어 띠를 보류하고 확정 전으로 적는다', ({ net, undecided, internal, remaining, text, onlyUndecided }) => {
    const data = reconciliationFixture()
    state.reconciliation = {
      ...data,
      transfers: {
        ...data.transfers!, internal_move_net: internal, undecided_net: undecided, undecided_activity_total: Math.abs(undecided),
        loan_principal_net: net, loan_principal_sent_total: Math.max(-net, 0), loan_principal_received_total: Math.max(net, 0), loan_principal_amount: Math.abs(net),
      },
    }
    renderPage()
    const region = screen.getByRole('region', { name: '왜 달라졌나' })
    expect(within(region).getByText('옮기지 않고 남음 (확정 전)').closest('div')).toHaveTextContent(remaining)
    expect(within(region).getByText(text)).toBeInTheDocument()
    const heading = within(region).getByRole('heading', { name: '남은 돈은 어디로 갔나' })
    expect(heading.parentElement!.parentElement!.querySelector('.h-3\\.5')).toBeNull()
    const href = within(region).getByRole('link', { name: '이체 목적 정하기' }).getAttribute('href')!
    expect(href.includes('undecided=1')).toBe(onlyUndecided)
  })

  it('반대 방향 거래가 없는 한쪽 상환은 확정으로 보고 띠를 그린다', () => {
    const data = reconciliationFixture()
    state.reconciliation = {
      ...data,
      transfers: { ...data.transfers!, transfer_net: -1_750_000, undecided_net: -50_000, undecided_activity_total: 50_000, loan_principal_net: -200_000, loan_principal_sent_total: 200_000, loan_principal_amount: 200_000 },
    }
    renderPage()
    const region = screen.getByRole('region', { name: '왜 달라졌나' })
    expect(within(region).getByText('옮기지 않고 남음').closest('div')).toHaveTextContent('250,000원')
    const heading = within(region).getByRole('heading', { name: '남은 돈은 어디로 갔나' })
    expect(heading.parentElement!.parentElement!.querySelector('.h-3\\.5')).not.toBeNull()
  })

  it('남은 돈의 행방은 이체와 옮기지 않은 돈으로 나누고 더하면 남은 돈이 된다', () => {
    renderPage()
    const region = screen.getByRole('region', { name: '왜 달라졌나' })
    const terms = within(region).getAllByRole('term').map((term) => `${term.textContent} ${term.nextElementSibling?.textContent}`)
    expect(terms).toEqual(['투자·저축 1,500,000원', '옮기지 않고 남음 500,000원'])
  })

  it('보류된 항목은 폭포 그래프에서 0원이 아니라 보류로 적는다', () => {
    state.reconciliation = reconciliationFixture('snapshot_dates_mismatched')
    renderPage()
    expect(screen.getByText(/대출 잔액 감소, 설명되지 않는 차이계산을 보류해 막대를 그리지 않았습니다/)).toBeVisible()
  })

  it('쓸 수 있는 때로 묶으면 등급 미지정 자산을 따로 세어 보인다', () => {
    renderPage()
    fireEvent.click(screen.getByRole('tab', { name: '쓸 수 있는 때' }))
    const list = screen.getByRole('list', { name: '쓸 수 있는 때별 자산' })
    expect(within(list).getByText('즉시 사용').closest('li')).toHaveTextContent('8,100,000원')
    expect(within(list).getByText('미정').closest('li')).toHaveTextContent('1건')
  })
})
