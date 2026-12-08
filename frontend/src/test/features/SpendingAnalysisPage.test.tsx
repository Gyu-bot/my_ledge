import { expectInfoTooltip } from '../expectInfoTooltip'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { SpendingAnalysisPage } from '../../features/spending-analysis/SpendingAnalysisPage'
import { WaterfallCard } from '../../features/spending-analysis/WaterfallCard'
import { waterfallSteps } from '../../features/spending-analysis/analysisModel'
import type { MetricDataStatusResponse, SpendCubeQuery } from '../../types/metrics'
import type { ReadContributionQuery, ReadContributionsResponse } from '../../types/readSurface'
import type { TransactionListParams } from '../../types/transaction'
import { basisFixture, contractFixture, contributionsFixture, cubeFixture, dataStatusFixture, failed, monthFixture, query, reviewItemsFixture } from './metricsFixtures'

let status: ReturnType<typeof query<MetricDataStatusResponse>> | ReturnType<typeof failed>
let refund: boolean
let unavailable: boolean
const cubeCalls: SpendCubeQuery[] = []
const contributionCalls: ReadContributionQuery[] = []
const transactionCalls: TransactionListParams[] = []

vi.mock('../../hooks/useWriteAccess', () => ({ useWriteAccess: () => true }))
vi.mock('../../hooks/useAnalytics', () => ({ useReviewPurchaseGateCandidate: () => ({ mutate: vi.fn(), isPending: false, error: null }) }))
vi.mock('../../hooks/useNature', () => ({ useRecurringCommitments: () => query({ items: [
  { id: 17, label: '합성 구독', merchant: '샘플 편의점', cycle: 'monthly', adjustability: 'adjustable' },
] }) }))
vi.mock('../../hooks/useTransactions', () => ({
  useTransactionList: (params: TransactionListParams) => {
    transactionCalls.push(params)
    return query({ items: [], total: 0, page: 1, per_page: 20 })
  },
}))
vi.mock('../../features/analysis/SpendingReferenceCard', () => ({ SpendingReferenceCard: ({ period }: { period: string }) => <div data-testid="spending-reference">{period}</div> }))

function contributionData(params: ReadContributionQuery): ReadContributionsResponse['data'] {
  const original = contributionsFixture()
  const prev = params.baseline === 'previous_month'
  const inProgress = params.period === '2026-08'
  const missing = prev && unavailable
  const scopeOffset = (params.spend_scope === 'living' ? -40_000 : 0) + (params.one_off === 'include' ? 14_000 : 0)
  const target = 125_000 + scopeOffset + (refund ? -8_000 : 0)
  const previous = target - 25_000
  return {
    ...original,
    comparison: basisFixture({
      baseline_method: params.baseline,
      baseline_status: missing ? 'none' : 'full',
      target_month_status: inProgress ? 'in_progress' : 'closed',
      target_start_date: `${params.period}-01`,
      target_end_date: `${params.period}-${inProgress ? '14' : '31'}`,
      partial_month_handling: inProgress ? 'same_elapsed_days' : 'closed_month_full',
    }),
    level: params.level ?? 'category',
    spend_scope: params.spend_scope ?? 'total',
    category: params.category ?? null,
    target_total: target,
    baseline_total: missing ? null : previous,
    change_total: missing ? null : 25_000,
    items: [
      { ...original.items[0], category: '기타', target_amount: 15_000, change_amount: 6_000 },
      { ...original.items[1], category: '', target_amount: 20_000, change_amount: -2_000 },
    ],
    lists: params.lists ?? 'both',
    items_summary: {
      requested: true, total_count: 5, returned_count: 2, truncated: true,
      returned_change_amount_sum: 4000, not_returned_change_amount_sum: 21000,
      returned_target_amount_sum: 35000, not_returned_target_amount_sum: target - 35000, items_without_change_count: 0,
    },
    twelve_month_items_summary: null, sum_item_changes: missing ? null : 25000, non_additive_gap: missing ? null : 0,
  }
}

vi.mock('../../hooks/useMetrics', () => ({
  useDataStatus: () => status,
  useMonthlyFlow: (params: { start_period?: string; end_period?: string }) =>
    query({ contract: contractFixture(), items: [
      monthFixture('2026-03', 'closed'), monthFixture('2026-06', 'closed'), monthFixture('2026-07', 'closed'), monthFixture('2026-08', 'in_progress'),
    ].filter((month) => month.period >= (params.start_period ?? '') && month.period <= (params.end_period ?? '9999')) }),
  useSpendCube: () => query(cubeFixture([{ commitment_kind: 'installment', amount: 50_000 }], ['commitment_kind'])),
  useReadSpendCube: (params: SpendCubeQuery) => {
    cubeCalls.push(params)
    const period = params.end_period
    const scopeOffset = (params.spend_scope === 'living' ? -40_000 : 0) + (params.one_off === 'include' ? 14_000 : 0)
    const dimensions = params.group_by.join(',')
    const cube = dimensions === 'merchant' ? cubeFixture([{ merchant: '샘플 편의점', amount: 20_000, charge_total: 25_000, refund_total: 5_000 }], params.group_by)
      : dimensions === 'recurring_commitment_id' ? cubeFixture([{ recurring_commitment_id: 17, amount: 123_456 }, { recurring_commitment_id: 71, amount: 789_000 }], params.group_by)
      : dimensions === 'adjustability,commitment_kind' ? cubeFixture([
        { adjustability: 'protected', amount: 50_000 }, { adjustability: 'adjustable', commitment_kind: 'recurring', amount: 30_000 },
        { adjustability: 'adjustable', amount: 20_000 }, { adjustability: 'undecided', amount: 10_000 },
      ], params.group_by)
      : cubeFixture([
        { period, effective_category_major: '', amount: 20_000 },
        { period, effective_category_major: '미분류', amount: refund ? -3_000 : 5_000 },
        { period, effective_category_major: '식비', amount: 85_000 + scopeOffset },
        { period, effective_category_major: '기타', amount: 15_000 },
        { period: '2026-06', effective_category_major: '식비', amount: 51_000 },
      ], params.group_by)
    return query({ data: { ...cube, row_count: cube.rows.length, returned_count: cube.rows.length, truncated: false, filters: {} } })
  },
  useReadContributions: (params: ReadContributionQuery) => {
    contributionCalls.push(params)
    return query({ data: contributionData(params) })
  },
  useReviewItems: () => query(reviewItemsFixture()),
}))

function Url() {
  return <output data-testid="analysis-url">{useLocation().search}</output>
}

function renderPage(path = '/analysis') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}><SpendingAnalysisPage /><Url /></MemoryRouter></QueryClientProvider>)
}

beforeEach(() => {
  const bounds = HTMLElement.prototype.getBoundingClientRect
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return this.classList.contains('recharts-responsive-container')
      ? new DOMRect(0, 0, 360, 240)
      : bounds.call(this)
  })
  status = query(dataStatusFixture())
  refund = false
  unavailable = false
  cubeCalls.length = contributionCalls.length = transactionCalls.length = 0
})

afterEach(() => vi.restoreAllMocks())

describe('T074 spending analysis', () => {
  it.each([
    ['total', 'exclude', '₩85,000'], ['total', 'include', '₩99,000'],
    ['living', 'exclude', '₩45,000'], ['living', 'include', '₩59,000'],
  ] as const)('keeps the %s/%s basis across the cube, waterfall, sorted table and drilldown', (spend_scope, one_off, amount) => {
    renderPage(`/analysis?period=2026-07&spend_scope=${spend_scope}&one_off=${one_off}&category=`)
    const scope = { spend_scope, one_off }
    expect(cubeCalls).toContainEqual(expect.objectContaining({ ...scope, start_period: '2026-02', end_period: '2026-07', group_by: ['period', 'effective_category_major'] }))
    expect(contributionCalls).toContainEqual({ ...scope, period: '2026-07', baseline: 'previous_month', lists: 'monthly', limit: 1000 })
    expect(transactionCalls[transactionCalls.length - 1]).toMatchObject({ ...scope, category_major: '', sort: 'abs_amount_desc', start_date: '2026-07-01', end_date: '2026-07-31', type: '지출' })
    const table = within(screen.getByRole('table', { name: '카테고리 비교' }))
    expect(table.getByRole('row', { name: new RegExp(`식비.*${amount}`) })).toBeInTheDocument()
    expect(table.getByRole('button', { name: '미분류(빈 값)' })).toHaveAttribute('aria-expanded', 'true')
    expect(table.getByRole('button', { name: '미분류' })).toHaveAttribute('aria-expanded', 'false')
    const waterfall = screen.getByRole('heading', { name: '전달 → 선택월 지출 변화' }).closest('section')!
    expect(waterfall).toHaveTextContent('그 밖의 3개')
    expect(waterfall).toHaveTextContent('기타')
    const amountNumber = Number(amount.replace(/[^0-9]/g, ''))
    const target = amountNumber + 40_000
    expect(waterfall).toHaveTextContent(`선택월 ₩${target.toLocaleString('ko-KR')}`)
    const share = screen.getByRole('heading', { name: '선택월 카테고리 비중' }).closest('section')!
    const shareRows = within(share).getAllByRole('listitem')
    expect(shareRows.slice(-1)[0]).toHaveTextContent('기타')
    const renderedShares = shareRows.map((row) => Number(row.textContent?.match(/([\d.]+)%/)?.[1]))
    expect(Math.abs(renderedShares.reduce((sum, value) => sum + value, 0) - 100)).toBeLessThan(0.21)
    expect(screen.getByText(/자료 없음 ·/)).toHaveTextContent('2026년 5월')
    fireEvent.click(screen.getByRole('button', { name: '샘플 편의점' }))
    expect(transactionCalls[transactionCalls.length - 1]).toMatchObject({ ...scope, category_major: '', merchant: '샘플 편의점', sort: 'abs_amount_desc' })
    fireEvent.click(table.getByRole('button', { name: '미분류' }))
    expect(transactionCalls[transactionCalls.length - 1]).toMatchObject({ ...scope, category_major: '미분류' })
  })

  it('updates URL tabs, filters and the merchant baseline independently of the waterfall', () => {
    renderPage('/analysis?category=식비')
    expect(screen.getByRole('combobox', { name: '분석할 달' })).toHaveValue('2026-07')
    fireEvent.change(screen.getByLabelText('거래처 비교 기준'), { target: { value: 'previous_month' } })
    fireEvent.change(screen.getByLabelText('일회성'), { target: { value: 'only' } })
    fireEvent.change(screen.getByLabelText('지출 범위'), { target: { value: 'living' } })
    fireEvent.keyDown(screen.getByRole('tab', { name: '줄일 수 있는 지출' }), { key: 'Enter' })
    const url = new URLSearchParams(screen.getByTestId('analysis-url').textContent ?? '')
    expect(Object.fromEntries(url)).toMatchObject({ view: 'levers', one_off: 'only', spend_scope: 'living', baseline: 'previous_month', category: '식비' })
    expect(screen.getByRole('table', { name: '정기 지급 12개월 관측 합계' })).toHaveTextContent('합성 구독')
    expect(screen.getByRole('table', { name: '정기 지급 12개월 관측 합계' })).toHaveTextContent('₩123,456')
    expect(screen.getByRole('table', { name: '정기 지급 12개월 관측 합계' })).not.toHaveTextContent('789,000')
    expect(cubeCalls).toContainEqual(expect.objectContaining({ start_period: '2025-08', end_period: '2026-07', group_by: ['recurring_commitment_id'], commitment_kind: 'recurring', one_off: 'only', spend_scope: 'living' }))
    expect(screen.getByTestId('spending-reference')).toHaveTextContent('2026-07')
  })

  it('keeps official flow values and the empty months while stating observed count', () => {
    renderPage('/analysis?view=flow&spend_scope=living&one_off=only')
    expect(screen.getByRole('heading', { name: '최근 6개월 누적 잔여' }).closest('section')).toHaveTextContent('관측 3개월')
    expect(screen.getByRole('heading', { name: '월평균 잔여' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '최근 마감월 잔여율' }).closest('section')).toHaveTextContent('2026년 7월')
    expectInfoTooltip(screen.getByRole('button', { name: '최근 12개 마감월 설명' }), '공식 잔여 금액에는 적용하지 않습니다')
    expect(screen.getByText(/자료 없음 ·/)).toHaveTextContent('2026년 5월')
    fireEvent.click(screen.getByRole('button', { name: '수입 vs 지출' }))
    expect(screen.getByRole('button', { name: '수입 vs 지출' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByText('월 흐름 값 · 표로 보기'))
    const flow = within(screen.getByRole('table', { name: '월 흐름 값' }))
    expect(flow.getByRole('row', { name: /2026년 5월.*자료 없음/ })).toBeInTheDocument()
    const observed = monthFixture('2026-07', 'closed')
    expect(flow.getByRole('row', { name: /2026년 7월/ })).toHaveTextContent(observed.residual.toLocaleString('ko-KR'))
  })

  it('switches a net-refund month to signed amounts and never renders misleading share', () => {
    refund = true
    renderPage()
    expect(screen.getByRole('button', { name: '비중 100%' })).toBeDisabled()
    expect(screen.getByRole('note')).toHaveTextContent('순환급(음수)')
    expect(screen.getByRole('table', { name: '선택월 순액 순위' })).toHaveTextContent('-₩3,000')
    expect(screen.queryByRole('heading', { name: '선택월 카테고리 비중' })).not.toBeInTheDocument()
  })

  it('renders increases and decreases in opposite directions around a fixed 0 baseline and keeps exact reconciliation', () => {
    const data = contributionData({ period: '2026-07', baseline: 'previous_month' })
    const { container } = render(<WaterfallCard data={{ ...data, baseline_total: 3_615_000, target_total: 3_640_000 }} retry={vi.fn()} />)
    const chart = screen.getByRole('heading', { name: '전달 → 선택월 지출 변화' }).closest('section')
    expect(chart).toHaveTextContent('전달 ₩3,615,000+₩25,000→ 선택월 ₩3,640,000')
    expect(chart).toHaveTextContent('← 감소')
    expect(chart).toHaveTextContent('₩0')
    expect(chart).toHaveTextContent('증가 →')
    expect(chart).not.toHaveTextContent('워터폴')
    expect(container.querySelectorAll('[data-zero-axis="true"]').length).toBeGreaterThan(0)
    const incBar = container.querySelector('[data-direction="increase"]') as HTMLElement | null
    const decBar = container.querySelector('[data-direction="decrease"]') as HTMLElement | null
    expect(incBar?.style.left).toBe('50%')
    expect(decBar?.style.right).toBe('50%')
    fireEvent.click(screen.getByText('증감 내역 · 표로 보기'))
    expect(screen.getByRole('table', { name: '증감 내역' })).toHaveTextContent('선택월₩3,640,000₩3,640,000')
  })

  it('compares elapsed days and uses the server range for in-progress drilldown', () => {
    renderPage('/analysis?period=2026-08&category=')
    expect(screen.getByText(/전달 같은 경과일/)).toBeInTheDocument()
    expect(transactionCalls[transactionCalls.length - 1]).toMatchObject({ start_date: '2026-08-01', end_date: '2026-08-14' })
  })

  it('withholds the change chart when the previous month is missing', () => {
    unavailable = true
    renderPage()
    expect(screen.getByText('전달 비교 자료가 없어 지출 변화를 보류합니다.')).toBeInTheDocument()
    expect(screen.queryByText(/그 밖의 3개/)).not.toBeInTheDocument()
  })

  it('reconciles an omitted 21,000 won delta and separates literal 기타 from the synthetic bucket', () => {
    const data = contributionData({ period: '2026-07', baseline: 'previous_month' })
    const steps = waterfallSteps(data)
    expect(steps.find((step) => step.id === '__synthetic_other__')).toMatchObject({ label: '그 밖의 3개', amount: 21000 })
    expect(steps.find((step) => step.id === 'category:기타')).toMatchObject({ label: '기타', amount: 6000 })
    expect(steps[steps.length - 2]?.end).toBe(data.target_total)
    expect(steps[0].end + steps.slice(1, -1).reduce((sum, step) => sum + step.amount, 0)).toBe(data.target_total)
    expect(waterfallSteps(contributionData({ period: '2026-07', baseline: 'median_of_recent_closed_months' }))).toEqual([])
  })

  it('keeps the purchase and post-hoc review cards', () => {
    renderPage()
    expect(screen.getByRole('heading', { name: '기존 할부 회차를 뺀 지출' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '다시 볼 만한 거래' })).toBeInTheDocument()
  })
})
