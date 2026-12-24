import { expectInfoTooltip } from '../expectInfoTooltip'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { SpendingAnalysisPage } from '../../features/spending-analysis/SpendingAnalysisPage'
import { WaterfallCard } from '../../features/spending-analysis/WaterfallCard'
import { waterfallSteps } from '../../features/spending-analysis/analysisModel'
import type { MetricDataStatusResponse, ReadReviewItemsResponse, ReviewItem, SpendCubeQuery } from '../../types/metrics'
import type { ReadContributionQuery, ReadContributionsResponse } from '../../types/readSurface'
import type { TransactionListParams } from '../../types/transaction'
import { basisFixture, contractFixture, contributionsFixture, cubeFixture, dataStatusFixture, failed, monthFixture, query, reviewItemsFixture } from './metricsFixtures'

let status: ReturnType<typeof query<MetricDataStatusResponse>> | ReturnType<typeof failed>
let refund: boolean
let unavailable: boolean
let blankMerchant: boolean
let emptyTarget: boolean
let review: ReadReviewItemsResponse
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
      baseline_periods: prev ? [params.period === '2026-08' ? '2026-07' : '2026-06'] : original.comparison.baseline_periods,
      target_period: params.period,
      target_coverage: emptyTarget ? 'no_data' : 'observed',
      target_month_status: inProgress ? 'in_progress' : 'closed',
      target_start_date: `${params.period}-01`,
      target_end_date: `${params.period}-${inProgress ? '14' : '31'}`,
      partial_month_handling: !inProgress ? 'closed_month_full' : params.partial_month === 'full_previous_month' ? 'baseline_full_month' : 'same_elapsed_days',
    }),
    level: params.level ?? 'category',
    spend_scope: params.spend_scope ?? 'total',
    category: params.category ?? null,
    target_total: emptyTarget ? null : target,
    baseline_total: missing ? null : previous,
    change_total: missing ? null : 25_000,
    items: params.level === 'merchant' && blankMerchant ? [
      { ...original.items[0], category: '', merchant: '미분류', merchant_key: '미분류', target_amount: 3_000, baseline_amount: 0, change_amount: 3_000 },
      { ...original.items[0], category: '', merchant: '미분류', merchant_key: '', target_amount: 2_000, baseline_amount: 1_000, change_amount: 1_000 },
    ] : [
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
    const cube = dimensions === 'merchant' ? cubeFixture(blankMerchant ? [{ merchant: '미분류', amount: 3_000 }, { merchant: '', amount: 2_000 }] : [{ merchant: '샘플 편의점', amount: 20_000, charge_total: 25_000, refund_total: 5_000 }], params.group_by)
      : dimensions === 'period,recurring_commitment_id' ? cubeFixture([{ period: '2026-06', recurring_commitment_id: 17, amount: 100_000 }, { period: '2026-07', recurring_commitment_id: 17, amount: 23_456 }, { period: '2026-07', recurring_commitment_id: 71, amount: 789_000 }], params.group_by)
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
  useReviewItems: () => query(review),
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
  blankMerchant = false
  emptyTarget = false
  review = reviewItemsFixture()
  cubeCalls.length = contributionCalls.length = transactionCalls.length = 0
})

afterEach(() => vi.restoreAllMocks())

const row = (name: string) => within(screen.getByRole('list', { name: '카테고리 비교' })).getByRole('button', { name: new RegExp(`^${name} `) })
const figure = (label: string | RegExp) => screen.getByText(label, { selector: 'dt' }).closest('div')!

describe('지출 분석', () => {
  it.each([
    ['total', 'exclude', '85,000원'], ['total', 'include', '99,000원'],
    ['living', 'exclude', '45,000원'], ['living', 'include', '59,000원'],
  ] as const)('keeps the %s/%s basis across the cube, comparison, rows and drilldown', (spend_scope, one_off, amount) => {
    renderPage(`/analysis?period=2026-07&spend_scope=${spend_scope}&one_off=${one_off}&baseline=previous_month&category=`)
    const scope = { spend_scope, one_off }
    expect(cubeCalls).toContainEqual(expect.objectContaining({ ...scope, start_period: '2026-02', end_period: '2026-07', group_by: ['period', 'effective_category_major'] }))
    expect(contributionCalls).toContainEqual({ ...scope, period: '2026-07', baseline: 'previous_month', partial_month: 'full_previous_month', lists: 'monthly', limit: 1000 })
    expect(transactionCalls[transactionCalls.length - 1]).toMatchObject({ ...scope, category_major: '', sort: 'abs_amount_desc', start_date: '2026-07-01', end_date: '2026-07-31', type: '지출' })
    expect(row('식비')).toHaveAccessibleName(expect.stringContaining(amount))
    expect(row('미분류\\(빈 값\\)')).toHaveAttribute('aria-expanded', 'true')
    expect(row('미분류')).toHaveAttribute('aria-expanded', 'false')

    // 요약 숫자는 서버가 낸 합계를 그대로 쓴다
    const target = Number(amount.replace(/[^0-9]/g, '')) + 40_000
    expect(figure('7월에 나간 돈')).toHaveTextContent(`${target.toLocaleString('ko-KR')}원`)
    expect(figure('직전 달')).toHaveTextContent(`${(target - 25_000).toLocaleString('ko-KR')}원`)
    expect(figure('차이')).toHaveTextContent('+25,000원')
    const change = screen.getByRole('region', { name: '무엇이 달라졌나' })
    expect(change).toHaveTextContent('그 밖의 3개')
    expect(change).toHaveTextContent('기타')

    // 이름이 '기타'인 카테고리는 마지막에 두고, 비중은 합이 100%다
    const names = within(screen.getByRole('list', { name: '카테고리 비교' })).getAllByRole('button', { name: /원/ })
    expect(names[names.length - 1]).toHaveAccessibleName(/^기타 /)
    const shares = names.map((item) => Number(item.textContent?.match(/([\d.]+)%/)?.[1]))
    expect(Math.abs(shares.reduce((sum, value) => sum + value, 0) - 100)).toBeLessThan(0.21)
    expect(screen.getByText(/^자료 없음20/)).toHaveTextContent('2026년 5월')

    fireEvent.click(screen.getByRole('button', { name: '샘플 편의점' }))
    expect(transactionCalls[transactionCalls.length - 1]).toMatchObject({ ...scope, category_major: '', merchant: '샘플 편의점', sort: 'abs_amount_desc' })
    fireEvent.click(row('미분류'))
    expect(transactionCalls[transactionCalls.length - 1]).toMatchObject({ ...scope, category_major: '미분류' })
  })

  it('shows merchant charges and refunds next to the net amount', () => {
    renderPage('/analysis?category=식비')
    const merchant = screen.getByRole('button', { name: '샘플 편의점' })
    expect(merchant).toHaveTextContent('20,000원')
    expect(merchant).toHaveTextContent('결제 25,000원, 환불 5,000원')
    fireEvent.click(merchant)
    expect(merchant).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: '모든 거래처' }))
    expect(merchant).toHaveAttribute('aria-pressed', 'false')
  })

  it('keeps a blank merchant apart from a merchant that is literally named 미분류', () => {
    blankMerchant = true
    renderPage('/analysis?category=&baseline=previous_month')
    expect(screen.getByRole('button', { name: '거래처 없음' })).toHaveTextContent('직전 달 1,000원')
    expect(screen.getByRole('button', { name: '거래처 없음' })).toHaveTextContent('1,000원 많음')
    expect(within(screen.getByRole('list', { name: '거래처별 금액' })).getByRole('button', { name: '미분류' })).toHaveTextContent('3,000원 많음')
  })

  it.each([
    ['data_start', '직전 달은 기록이 시작되기 전이거나 달 중간부터 기록된 첫 달이라 비교하지 않습니다.'],
    ['baseline_start_date', '직전 달이 설정한 기준 구간 시작일보다 앞서 비교하지 않습니다.'],
    ['no_data', '직전 달 자료가 없어 비교하지 않습니다.'],
  ] as const)('says why the previous month is not a base (%s)', (baseline_unavailable_reason, text) => {
    unavailable = true
    const data = contributionData({ period: '2026-07', baseline: 'previous_month' })
    render(<WaterfallCard data={{ ...data, comparison: { ...data.comparison, baseline_unavailable_reason } }} retry={vi.fn()} />)
    expect(screen.getByRole('status')).toHaveTextContent(text)
  })

  it('opens and closes a category in place and sorts the rows', () => {
    renderPage()
    fireEvent.click(row('식비'))
    expect(screen.getByRole('region', { name: '식비 상세' })).toBeInTheDocument()
    fireEvent.click(row('식비'))
    expect(screen.queryByRole('region', { name: '식비 상세' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: '차이순' }))
    expect(within(screen.getByRole('list', { name: '카테고리 비교' })).getAllByRole('button')[0]).toHaveAccessibleName('기타 15,000원, 6개월 중앙값보다 6,000원 많음')
  })

  it('updates URL tabs and filters', () => {
    renderPage('/analysis?category=식비')
    expect(screen.getByRole('combobox', { name: '분석할 달' })).toHaveValue('2026-07')
    expect(screen.getByRole('option', { name: '2026년 8월 (진행월)' })).toBeInTheDocument()
    expect(contributionCalls).toContainEqual(expect.objectContaining({ baseline: 'median_of_recent_closed_months' }))
    fireEvent.click(screen.getByRole('tab', { name: '직전 달과' }))
    expect(contributionCalls[contributionCalls.length - 1]).toMatchObject({ baseline: 'previous_month', partial_month: 'full_previous_month' })
    fireEvent.click(screen.getByRole('tab', { name: '일회성만' }))
    fireEvent.click(screen.getByRole('tab', { name: '대출 빼고' }))
    fireEvent.keyDown(screen.getByRole('tab', { name: '줄일 수 있는 돈' }), { key: 'Enter' })
    const url = new URLSearchParams(screen.getByTestId('analysis-url').textContent ?? '')
    expect(Object.fromEntries(url)).toMatchObject({ view: 'levers', one_off: 'only', spend_scope: 'living', baseline: 'previous_month', category: '식비' })
    fireEvent.click(screen.getByRole('button', { name: '이전 달' }))
    expect(screen.getByTestId('analysis-url')).toHaveTextContent('period=2026-06')
  })

  it('splits what can be cut and lists only the adjustable recurring commitments', () => {
    renderPage('/analysis?view=levers&one_off=only&spend_scope=living')
    expect(screen.getByRole('heading', { name: '줄일 수 있는 돈 50,000원' })).toBeInTheDocument()
    expect(screen.getByText('2026년 7월에 나간 돈 110,000원의 45.5%')).toBeInTheDocument()
    const recurring = screen.getByRole('list', { name: '정기 지급 12개월 기록 합계' })
    expect(recurring).toHaveTextContent('합성 구독')
    expect(recurring).toHaveTextContent('123,456원')
    expect(recurring).not.toHaveTextContent('789,000')
    expect(within(recurring).getByRole('img', { name: '합성 구독 12개월 중 2개월에 나감' })).toBeInTheDocument()
    expect(cubeCalls).toContainEqual(expect.objectContaining({ start_period: '2025-08', end_period: '2026-07', group_by: ['period', 'recurring_commitment_id'], commitment_kind: 'recurring', one_off: 'only', spend_scope: 'living' }))
    expect(screen.getByTestId('spending-reference')).toHaveTextContent('2026-07')
    expect(screen.getByRole('region', { name: '할부를 빼고 보면' })).toHaveTextContent('500,000원')
  })

  it('keeps official flow values and the empty months while stating observed count', () => {
    renderPage('/analysis?view=flow&spend_scope=living&one_off=only')
    expect(figure('최근 6개월에 남은 돈')).toHaveTextContent('+1,350,000원')
    expect(figure('한 달 평균')).toHaveTextContent('+450,000원')
    expectInfoTooltip(screen.getByRole('button', { name: '한 달 평균 설명' }), '기록이 있는 3개월로 나눈 값')
    expect(figure('7월 남은 비율')).toHaveTextContent('45.0%')
    expectInfoTooltip(screen.getByRole('button', { name: '들어온 돈과 나간 돈 설명' }), '조건은 여기에 적용하지 않습니다')
    expect(screen.getByText(/^자료 없음20/)).toHaveTextContent('2026년 5월')
    const flow = within(screen.getByRole('table', { name: '달별 값' }))
    expect(flow.getByRole('row', { name: /2026년 5월.*자료 없음/ })).toBeInTheDocument()
    const observed = monthFixture('2026-07', 'closed')
    expect(flow.getByRole('row', { name: /2026년 7월/ })).toHaveTextContent(observed.residual.toLocaleString('ko-KR'))
  })

  it('switches a net-refund month to signed amounts and never renders misleading share', () => {
    refund = true
    renderPage()
    expect(screen.queryByRole('tab', { name: '비중' })).not.toBeInTheDocument()
    expect(screen.getByRole('note')).toHaveTextContent('(음수)')
    expect(row('미분류')).toHaveAccessibleName(/^미분류 -3,000원/)
    expect(row('식비')).toHaveTextContent('—')
    expect(row('식비')).not.toHaveTextContent('%')
  })

  it('starts at last month, joins the category changes and ends at this month, listing the same values as a table', () => {
    const data = contributionData({ period: '2026-07', baseline: 'previous_month' })
    render(<WaterfallCard data={data} retry={vi.fn()} />)
    const chart = screen.getByRole('region', { name: '무엇이 달라졌나' })
    expect(chart).toHaveTextContent('6월 한 달과 7월 한 달')
    for (const name of ['달 합계', '늘어난 지출 (+)', '줄어든 지출 (-)']) expect(chart).toHaveTextContent(name)
    fireEvent.click(screen.getByText(/^카테고리별 차이/, { selector: 'summary' }))
    const table = within(screen.getByRole('table', { name: '카테고리별 차이' }))
    expect(table.getByRole('row', { name: /^6월 한 달/ })).toHaveTextContent('100,000원100,000원')
    expect(table.getByRole('row', { name: /^기타/ })).toHaveTextContent('+6,000원106,000원')
    expect(table.getByRole('row', { name: /^미분류/ })).toHaveTextContent('-2,000원104,000원')
    expect(table.getByRole('row', { name: /^그 밖의 3개/ })).toHaveTextContent('+21,000원125,000원')
    expect(table.getByRole('row', { name: /^7월 한 달/ })).toHaveTextContent('125,000원125,000원')
  })

  it('compares an unfinished month with the whole previous month and says how far it is counted', () => {
    renderPage('/analysis?period=2026-08&category=&baseline=previous_month')
    expect(screen.getByRole('note')).toHaveTextContent('6개월 중앙값은 같은 날짜까지만 세고, 직전 달은 한 달 전체를 셉니다')
    expect(figure('8월 14일까지 나간 돈')).toBeInTheDocument()
    expect(figure('직전 달 전체')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: '무엇이 달라졌나' })).toHaveTextContent('7월 한 달과 8월 14일까지')
    expect(screen.getByRole('region', { name: '카테고리별 비중' })).toHaveTextContent('8월 14일까지 나간 돈')
    expect(contributionCalls.every((call) => call.partial_month === 'full_previous_month')).toBe(true)
    expect(transactionCalls[transactionCalls.length - 1]).toMatchObject({ start_date: '2026-08-01', end_date: '2026-08-14' })
  })

  it('keeps the median comparison on the same elapsed days while the change chart stays on last month', () => {
    renderPage('/analysis?period=2026-08')
    const median = contributionCalls.filter((call) => call.baseline === 'median_of_recent_closed_months')
    expect(median.length).toBeGreaterThan(0)
    expect(median.every((call) => call.partial_month === undefined)).toBe(true)
    expect(contributionCalls).toContainEqual(expect.objectContaining({ baseline: 'previous_month', partial_month: 'full_previous_month' }))
    expect(figure('6개월 같은 기간 중앙값')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: '무엇이 달라졌나' })).toHaveTextContent('7월 한 달과 8월 14일까지')
  })

  it('ranks category shares from large to small with the same values as the list, and opens the row', () => {
    renderPage()
    const table = within(screen.getByRole('region', { name: '카테고리별 비중' })).getByRole('table', { hidden: true })
    const shares = within(table).getAllByRole('row', { hidden: true }).slice(1).map((line) => within(line).getAllByRole('cell', { hidden: true }).map((cell) => cell.textContent ?? ''))
    expect(shares).toEqual([['식비', '68.0%', '85,000원'], ['미분류(빈 값)', '16.0%', '20,000원'], ['기타', '12.0%', '15,000원'], ['미분류', '4.0%', '5,000원']])
    for (const [name, share, amount] of shares) {
      const listed = row(name.replace(/[()]/g, '\\$&'))
      expect(listed).toHaveTextContent(share)
      expect(listed).toHaveTextContent(amount)
    }
    const bars = screen.getByRole('region', { name: '카테고리별 비중' }).querySelectorAll('.recharts-bar-rectangle')
    expect(bars).toHaveLength(4)
    fireEvent.click(bars[0])
    expect(row('식비')).toHaveAttribute('aria-expanded', 'true')
  })

  it('leaves the share empty in a net-refund month and keeps the amounts', () => {
    refund = true
    renderPage()
    const shares = within(screen.getByRole('region', { name: '카테고리별 비중' })).getByRole('table', { hidden: true })
    expect(shares).not.toHaveTextContent('%')
    expect(shares).toHaveTextContent('-3,000원')
    // 막대가 없는 환불 카테고리도 그래프에서 금액을 읽을 수 있다
    const drawn = [...screen.getByRole('region', { name: '카테고리별 비중' }).querySelectorAll('svg text')].map((text) => text.textContent)
    expect(drawn).toContain('-3,000원')
  })

  it('withholds the change chart when the previous month is missing', () => {
    unavailable = true
    renderPage('/analysis?baseline=previous_month')
    expect(screen.getByText('직전 달 자료가 없어 비교하지 않습니다.')).toBeInTheDocument()
    expect(figure('직전 달')).toHaveTextContent('자료 없음')
    expect(screen.queryByText(/그 밖의 3개/)).not.toBeInTheDocument()
  })

  it('says the chosen month is empty instead of blaming the totals', () => {
    emptyTarget = true
    renderPage()
    expect(screen.getByText('고른 달에 기록된 거래가 없어 비교하지 않습니다.')).toBeInTheDocument()
    expect(screen.queryByText(/합계와 맞지 않아/)).not.toBeInTheDocument()
  })

  it('opens on a month the picker offers when the last closed month has no records', () => {
    const data = dataStatusFixture()
    status = query({ ...data, closed_periods: ['2026-04', '2026-06'], as_of: { ...data.as_of, last_closed_period: '2026-07' } })
    renderPage()
    expect(screen.getByRole('combobox', { name: '분석할 달' })).toHaveValue('2026-06')
    expect(contributionCalls.every((call) => call.period === '2026-06')).toBe(true)
  })

  it('reconciles an omitted 21,000 won delta and separates literal 기타 from the synthetic bucket', () => {
    const data = contributionData({ period: '2026-07', baseline: 'previous_month' })
    const steps = waterfallSteps(data)
    expect(steps.find((step) => step.id === '__synthetic_other__')).toMatchObject({ label: '그 밖의 3개', amount: 21000 })
    expect(steps.find((step) => step.id === 'category:기타')).toMatchObject({ label: '기타', amount: 6000 })
    expect(steps[0]).toMatchObject({ kind: 'total', label: '6월 한 달', amount: data.baseline_total })
    expect(steps[steps.length - 1]).toMatchObject({ kind: 'total', label: '7월 한 달', amount: data.target_total })
    expect(steps[steps.length - 2]?.end).toBe(data.target_total)
    expect(steps.slice(1, -1).reduce((sum, step) => sum + step.amount, 0)).toBe(data.change_total)
  })

  it('does not draw the chart when the parts miss the end by one won', () => {
    const data = contributionData({ period: '2026-07', baseline: 'previous_month' })
    const off = { ...data, target_total: (data.target_total ?? 0) + 1 }
    expect(waterfallSteps(off)).toEqual([])
    render(<WaterfallCard data={off} retry={vi.fn()} />)
    expect(screen.getByRole('status')).toHaveTextContent('차이를 더한 값이 합계와 맞지 않아 그리지 않습니다.')
  })

  it('keeps the post-hoc review actions', () => {
    renderPage()
    const review = within(screen.getByRole('region', { name: '다시 볼 만한 거래' }))
    for (const name of ['이 거래 고치기', '봤음으로 표시', '14일 뒤 다시', '넘기기']) expect(review.getByRole('button', { name })).toBeEnabled()
  })

  it('groups review items into cards with server counts, largest first, and only the other reasons per row', () => {
    const base = reviewItemsFixture()
    const reason = (code: string) => ({ ...base.data.items[0].listed_because[0], code, code_label: `이유 ${code}` })
    const items = [100, 400, 200, 300].map((amount, index): ReviewItem => ({
      ...base.data.items[0], transaction_id: index + 1, merchant: `합성 상점 ${amount}`, amount, review_group: 'large_amount', review_group_label: '금액이 큰 지출',
      listed_because: [reason('large_oneoff'), ...(amount === 400 ? [reason('merchant_spike'), reason('unknown_reason')] : [])],
    }))
    review = { ...base, data: { ...base.data, items, total: 9, truncated: true, groups: [
      { code: 'large_amount', label: '금액이 큰 지출', description: '한 번에 쓴 금액이 큰 지출 기준을 넘었습니다.', item_count: 9, transaction_count: 9, pending_count: 7, transaction_amount_total: 9_000 },
      { code: 'new_merchant', label: '처음 간 곳', description: '', item_count: 0, transaction_count: 0, pending_count: 0, transaction_amount_total: null },
    ] } }
    renderPage()
    const section = within(screen.getByRole('region', { name: '다시 볼 만한 거래' }))
    expect(section.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)).toEqual(['금액이 큰 지출 9건'])
    expect(section.getByText('9,000원')).toBeInTheDocument()
    expect(section.getByText(/아직 안 본 거래 7건/)).toBeInTheDocument()
    const list = section.getByRole('list', { name: '금액이 큰 지출 목록' })
    const names = () => within(list).getAllByText(/^합성 상점/).map((node) => node.textContent)
    expect(names()).toEqual(['합성 상점 400', '합성 상점 300', '합성 상점 200'])
    expect(within(list).getByRole('list', { name: '다른 이유' })).toHaveTextContent(/^평소보다 많이 씀$/)
    expect(section.queryByText(/이유 /)).not.toBeInTheDocument()
    fireEvent.click(section.getByRole('button', { name: '금액이 큰 지출 나머지 보기' }))
    expect(names()).toHaveLength(4)
    expect(section.getByText(/전체 9건 가운데 4건까지/)).toBeInTheDocument()
    expect(section.getByText('9건 가운데 4건만 받아 왔습니다.')).toBeInTheDocument()
  })

  it('names what a mixed card total covers', () => {
    const base = reviewItemsFixture()
    review = { ...base, data: { ...base.data, groups: base.data.groups.map((group) => group.code === 'category_change' ? { ...group, item_count: 3, transaction_count: 2, transaction_amount_total: 150_000 } : group) } }
    renderPage()
    expect(screen.getByText('거래 2건 합계')).toBeInTheDocument()
  })

  it('explains a card whose items were all cut by the list limit', () => {
    const base = reviewItemsFixture()
    const items = base.data.items.filter((item) => item.review_group !== 'category_change')
    review = { ...base, data: { ...base.data, items, truncated: true } }
    renderPage()
    expect(screen.getByText('이달 항목이 많아 이 묶음의 거래는 받아 오지 못했습니다.')).toBeInTheDocument()
  })
})
