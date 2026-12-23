import { expectInfoTooltip } from '../expectInfoTooltip'
vi.mock('../../features/analysis/SpendingReferenceCard', () => ({ SpendingReferenceCard: ({ period }: { period: string }) => <div data-testid="spending-reference">{period}</div> }))
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { MonthClosePage } from '../../features/monthclose/MonthClosePage'
import type { MonthlyProjection } from '../../types/incomeProjection'
import type { SpendCubeQuery } from '../../types/metrics'
import type { TransactionListParams, TransactionResponse } from '../../types/transaction'
import { commitmentsFixture, hygieneFixture, readDataStatusFixture } from './workbenchFixtures'
import { projectionFixture } from './projectionFixtures'
import {
  accuracyFixture,
  basisFixture,
  contractFixture,
  cubeFixture,
  dataStatusFixture,
  failed,
  loading,
  monthFixture,
  query,
} from './metricsFixtures'

function inProgressProjection(): MonthlyProjection {
  return {
    ...projectionFixture(),
    period: '2026-08',
    as_of_date: '2026-08-14',
    observed_through: '2026-08-14',
    remaining_period_start: '2026-08-15',
    as_of_basis: 'transaction_as_of',
    missing_reasons: ['정기 수입을 식별할 이력이 없음'],
    remaining_expense_adjustability: {
      basis: '남은 지출 가정(known_expected_remaining_expense)을 조정 가능성 비율로 나눔',
      protected_amount: 500_000,
      adjustable_amount: 100_000,
      undecided_amount: 300_000,
      total_amount: 900_000,
      undecided_share_pct: 33.3,
    },
  }
}

let statusState: ReturnType<typeof query> | ReturnType<typeof failed> | ReturnType<typeof loading>
let flowState: ReturnType<typeof query> | ReturnType<typeof failed> | ReturnType<typeof loading>
let dashboardState: ReturnType<typeof query> | ReturnType<typeof failed>
let coverageState = readDataStatusFixture()
const comparisonCalls: Array<{ period: string; baseline?: string }> = []
let dailyState: ReturnType<typeof query> | ReturnType<typeof failed>
let accuracyState: ReturnType<typeof query> | ReturnType<typeof failed>
const cubeCalls: SpendCubeQuery[] = []
const txCalls: TransactionListParams[] = []

function tx(id: number, merchant: string, category: string, amount: number, type = '지출'): TransactionResponse {
  return {
    id, date: '2026-07-10', time: '12:00:00', type, category_major: category, category_minor: null,
    category_major_user: null, category_minor_user: null, effective_category_major: category, effective_category_minor: null,
    description: merchant, merchant, amount, currency: 'KRW', payment_method: null, cost_kind: null,
    fixed_cost_necessity: null, spend_necessity: null, cost_classification_source: null, recurring_payment_kind: null,
    memo: null, is_deleted: false, merged_into_id: null, is_edited: false, source: 'excel',
    created_at: '2026-07-10T00:00:00', updated_at: '2026-07-10T00:00:00',
  } as TransactionResponse
}

vi.mock('../../components/ui/chart', () => ({
  ChartContainer: () => <div data-testid="chart" />,
  ChartTooltip: () => null,
  ChartTooltipContent: () => null,
}))
vi.mock('../../hooks/useAssets', () => ({
  useNetWorthHistory: () => query({ items: [{ snapshot_date: '2026-06-30', net_worth: '1000000' }, { snapshot_date: '2026-07-31', net_worth: '1600000' }] }),
}))

vi.mock('../../hooks/useTransactions', () => ({
  useTransactionList: (params: TransactionListParams) => {
    txCalls.push(params)
    if (params.type === '수입') return query({ total: 1, page: 1, per_page: 200, items: [tx(11, '샘플 급여처', '샘플 수입', 1_000_000, '수입')] })
    return query({
      total: 3, page: 1, per_page: 200,
      items: [tx(21, '샘플 마트', '샘플 식비', -40_000), tx(22, '샘플 마트', '샘플 식비', -20_000), tx(23, '샘플 마트 2호점', '샘플 식비', -9_000)],
    })
  },
}))

vi.mock('../../hooks/useMetrics', () => ({
  useDataStatus: () => statusState,
  useCommitments: () => query(commitmentsFixture()),
  useReadHygieneSummary: () => query(hygieneFixture()),
  useMonthProjection: () => dashboardState,
  useReadDataStatus: () => query(coverageState),
  useMonthlyFlow: () => flowState,
  useSpendCube: (params: SpendCubeQuery | null) => {
    if (!params) return loading()
    cubeCalls.push(params)
    if (params.group_by.join(',') === 'flow_row') {
      return query(cubeFixture([
        { flow_row: 'undecided', amount: 60_000, transaction_count: 2 },
        { flow_row: 'ad_hoc_adjustable', amount: 30_000, transaction_count: 1 },
      ], ['flow_row']))
    }
    return query(cubeFixture([
      { effective_category_major: '샘플 식비', merchant: '샘플 마트', amount: 60_000, transaction_count: 2 },
      { effective_category_major: '샘플 생활', merchant: '샘플 마트', amount: 0, transaction_count: 1 },
    ], ['effective_category_major', 'merchant']))
  },
  useMonthlyFlowComparison: (period: string, baseline?: string) => {
    comparisonCalls.push({ period, baseline })
    const previous = baseline === 'previous_month'
    return query({
      contract: contractFixture(),
      comparison: basisFixture(previous ? {
        baseline_method: 'previous_month', baseline_method_label: '직전 월',
        baseline_periods: ['2026-06'], baseline_month_count: 1, baseline_months_requested: 1,
        baseline_status: 'full', skipped_periods: [],
      } : {}),
      measures: [{
        key: 'undecided_total', label: '미정', target_amount: 60_000, baseline_values: [],
        baseline_amount: previous ? 75_000 : 50_000,
        change_amount: previous ? -15_000 : 10_000,
      }],
      residual_rate: null,
    })
  },
  useDailyFlow: () => dailyState,
  useTransferTransactions: () => query({ total_count: 0, undecided_count: 0, undecided_activity_total: 0, activity_total: 0, items: [] }),
  useProjectionAccuracy: () => accuracyState,
}))

beforeEach(() => {
  coverageState = readDataStatusFixture()
  comparisonCalls.length = 0
  statusState = query(dataStatusFixture())
  flowState = query({
    contract: contractFixture(),
    items: [
      monthFixture('2026-06', 'closed', 2),
      monthFixture('2026-07', 'closed'),
      monthFixture('2026-08', 'in_progress', 0.5),
    ],
  })
  dashboardState = query({ data: inProgressProjection() })
  accuracyState = query(accuracyFixture())
  dailyState = query({ data: { period: '2026-08', period_month_status: 'in_progress', recorded_through: '2026-08-14', items: [
    { date: '2026-08-03', income: 0, outflow: 40_000, loan_outflow: 0, one_off_outflow: 0, net: -40_000, cumulative_net: -40_000 },
    { date: '2026-08-14', income: 0, outflow: 660_000, loan_outflow: 0, one_off_outflow: 0, net: -660_000, cumulative_net: -700_000 },
  ] } })
  cubeCalls.length = 0
  txCalls.length = 0
})

function renderPage(path = '/') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <MonthClosePage />
    </MemoryRouter>,
  )
}

function flowTable(period = '2026-07') {
  if (!screen.queryByRole('list', { name: `${period} 월 흐름표` })) fireEvent.click(screen.getByRole('tab', { name: '모든 줄' }))
  return screen.getByRole('list', { name: `${period} 월 흐름표` })
}

function trendTable() {
  fireEvent.click(screen.getByRole('tab', { name: '표' }))
  return screen.getByRole('table', { name: '최근 12개월 월 흐름' })
}

function expandProgressLines() {
  const button = screen.getByRole('button', { name: /기록 누적을 줄마다 보기/ })
  expect(button).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(button)
  expect(button).toHaveAttribute('aria-expanded', 'true')
}

describe('MonthClosePage — 월 결산', () => {
  it('서버가 준 남은 비율을 그대로 표시하며 금액에서 다시 계산하지 않는다', () => {
    flowState = query({
      contract: contractFixture(),
      items: [
        { ...monthFixture('2026-07', 'closed'), residual_rate: 0.1234 },
        { ...monthFixture('2026-08', 'in_progress'), residual_rate: null },
      ],
    })
    renderPage()
    expect(screen.getAllByText(/12.3%/).length).toBeGreaterThan(0)
    expect(within(screen.getByRole('region', { name: '핵심 지표' })).queryByText(/45.0%/)).not.toBeInTheDocument()
    expandProgressLines()
    const progress = screen.getByRole('list', { name: '2026-08 기록 누적' })
    expect(within(progress).queryByText('현금 남은 비율')).not.toBeInTheDocument()
  })

  it('핵심 지표·돈의 흐름·추이·진행월·정리 순서로 두고 흐름표의 모든 줄을 열 수 있다', () => {
    renderPage()
    expect(screen.getByRole('heading', { level: 1, name: '홈' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: '7월 돈의 흐름' })).toBeInTheDocument()
    expect(screen.getByText(/2026년 7월 들어온 돈 1,000,000원, 약정 280,000원, 그때그때 쓴 돈 270,000원, 남은 돈 \+450,000원/)).toBeInTheDocument()
    const order = ['7월 돈의 흐름', '지난 12개월', '8월, 지금까지', '정리할 것'].map((name) => screen.getByRole('heading', { level: 2, name }))
    for (let index = 1; index < order.length; index += 1) expect(order[index - 1].compareDocumentPosition(order[index]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const table = flowTable()
    expect(within(table).getByRole('button', { name: /들어온 돈 1,000,000원/ })).toBeInTheDocument()
    expect(within(table).getByRole('button', { name: /나간 돈 \(약정 \+ 수시 \+ 미정\) 550,000원/ })).toBeInTheDocument()
    expect(within(table).getByRole('button', { name: /남은 돈 \(들어온 돈 − 나간 돈\) \+450,000원/ })).toBeInTheDocument()
    expect(within(table).getByRole('button', { name: /목적 미정 이체 -20,000원/ })).toBeInTheDocument()
    expect(screen.getAllByText(/45.0%/).length).toBeGreaterThan(0)
    expect(screen.getByRole('region', { name: '핵심 지표' }).compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByRole('link', { name: '미분류 대분류' })).toHaveAttribute('href', '/ledger?uncategorized_major=1')
    expect(screen.getByRole('link', { name: '할부 연결 미확인' })).toHaveAttribute('href', '/cleanup/installments?tab=links&linked=unlinked&unconfirmed_only=1')
  })

  it('불러오는 동안에는 자료가 없다고 말하지 않는다', () => {
    flowState = loading()
    renderPage()
    const kpis = screen.getByRole('region', { name: '핵심 지표' })
    expect(kpis).toHaveAttribute('aria-busy', 'true')
    expect(kpis).not.toHaveTextContent(/없음|—/)
  })

  it('순자산 직전 스냅샷 차이와 월 약정 부담의 근거를 표시한다', () => {
    renderPage()
    const kpis = screen.getByRole('region', { name: '핵심 지표' })
    expect(within(kpis).getByText('2026년 7월 31일, 직전보다 +60만원')).toBeInTheDocument()
    expectInfoTooltip(within(kpis).getByRole('button', { name: '기록된 월 약정 설명' }), '진행 중인 대출, 할부, 정기 지급을 더한 값입니다')
    expect(within(kpis).getByText(/^그중 정기 지급 /)).toBeInTheDocument()
  })

  it('URL의 month로 다른 마감월을 고를 수 있고, 진행월은 고를 수 없다', () => {
    renderPage('/?month=2026-06')
    expect(screen.getByRole('heading', { name: '6월 돈의 흐름' })).toBeInTheDocument()
    const select = screen.getByRole('combobox', { name: '결산할 마감월' })
    const options = within(select).getAllByRole('option').map((option) => option.getAttribute('value'))
    expect(options).toEqual(['2026-07', '2026-06', '2026-04', '2026-03', '2026-02', '2026-01'])
    expect(options).not.toContain('2026-08')
  })

  it('진행월 기록 누적과 월말 추정을 서로 다른 영역에 나눠 보이고 비율은 내지 않는다', () => {
    renderPage()
    expect(screen.getByRole('button', { name: /기록 누적을 줄마다 보기.*\+225,000원/ })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('list', { name: '2026-08 기록 누적' })).not.toBeInTheDocument()
    expect(screen.getByText(/8월 14일까지 들어온 돈에서 나간 돈을 빼면 -700,000원입니다. 월말 추정은 \+1,400,000원입니다/)).toBeInTheDocument()
    expandProgressLines()
    const observed = screen.getByRole('list', { name: '2026-08 기록 누적' })
    expect(within(observed).getByRole('button', { name: /들어온 돈 500,000원/ })).toBeInTheDocument()
    expect(within(observed).getByRole('button', { name: /나간 돈 275,000원/ })).toBeInTheDocument()
    expect(screen.queryByText('진행월에는 내지 않음')).not.toBeInTheDocument()

    const observedPart = screen.getByRole('region', { name: '추정에 쓴 기록' })
    expect(within(observedPart).getByText('-700,000원')).toBeInTheDocument()
    const assumption = screen.getByRole('region', { name: '남은 기간 추정' })
    expect(screen.getByText(/2026년 8월 15일부터 월말까지/)).toBeInTheDocument()
    expect(within(assumption).getAllByText('추정').length).toBeGreaterThan(1)
    expect(within(assumption).getByText('+3,000,000원')).toBeInTheDocument()
    expect(screen.getByText(/조정 가능성 미정 33.3%/)).toBeInTheDocument()
    expect(within(observedPart).queryByText('+3,000,000원')).not.toBeInTheDocument()

    const result = screen.getByRole('region', { name: '월말 추정 값' })
    expect(within(result).getByText('+1,400,000원')).toBeInTheDocument()
    expectInfoTooltip(screen.getByRole('button', { name: '추정 신뢰도 설명' }), '판단이나 권고가 아닙니다')
    expect(within(result).getByText('정기 수입을 식별할 이력이 없음')).toBeInTheDocument()
  })

  it('지난 마감월 되짚기 오차를 기준일 구간별로 보인다', () => {
    renderPage()
    expandProgressLines()
    const table = screen.getByRole('table', { name: '지난 마감월 되짚기 오차' })
    expect(within(table).getByText('지금 구간')).toBeInTheDocument()
    expect(within(table).getByText('-120,000원')).toBeInTheDocument()
    expect(within(table).getByText('4회, 보류 2회')).toBeInTheDocument()
    expect(within(table).getByText('+4.0%')).toBeInTheDocument()
  })

  it('남은 지출을 추정하지 못하면 월말 값 대신 보류와 이유를 보인다', () => {
    dashboardState = query({
      data: { ...inProgressProjection(), projected_month_end_net: null, expected_remaining_expense: null, missing_reasons: ['변동 지출 기준 달이 부족함'] },
    })
    renderPage()
    expandProgressLines()
    const result = screen.getByRole('region', { name: '월말 추정 값' })
    expect(within(result).getByText('추정 보류')).toBeInTheDocument()
    expect(within(result).getByText('보류 이유')).toBeInTheDocument()
    expect(within(result).getByText('변동 지출 기준 달이 부족함')).toBeInTheDocument()
    expect(within(result).getByText(/이것은 월말 추정이 아닙니다/)).toBeInTheDocument()
  })

  it('날짜별 누적을 못 읽어도 월말 추정과 줄별 누적은 그대로다', () => {
    dailyState = failed('503: down')
    renderPage()
    expect(screen.getByText(/날짜별 누적: 데이터베이스 조회가 실패했습니다/)).toBeInTheDocument()
    expect(screen.getByRole('region', { name: '월말 추정 값' })).toHaveTextContent('+1,400,000원')
    expandProgressLines()
    expect(screen.getByRole('list', { name: '2026-08 기록 누적' })).toBeInTheDocument()
  })

  it('앞뒤 단추로 마감월을 옮기고, 빈 달은 건너뛴다', () => {
    renderPage()
    expect(screen.getByRole('button', { name: '다음 달' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: '이전 달' }))
    expect(screen.getByRole('heading', { name: '6월 돈의 흐름' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: '결산할 마감월' })).toHaveValue('2026-06')
    fireEvent.click(screen.getByRole('button', { name: '이전 달' }))
    expect(screen.getByRole('combobox', { name: '결산할 마감월' })).toHaveValue('2026-04')
  })

  it('환급이 더 많은 줄이 있거나 들어온 돈이 없으면 그림 대신 이유와 모든 줄을 보인다', () => {
    flowState = query({ contract: contractFixture(), items: [{ ...monthFixture('2026-07', 'closed'), ad_hoc_adjustable_total: -10_000 }] })
    const view = renderPage()
    expect(screen.getByText(/돌려받은 돈이 더 많은 줄이 있어/)).toBeInTheDocument()
    expect(screen.getByRole('list', { name: '2026-07 월 흐름표' })).toBeInTheDocument()
    view.unmount()
    flowState = query({ contract: contractFixture(), items: [{ ...monthFixture('2026-07', 'closed'), income_total: 0 }] })
    renderPage()
    expect(screen.getByText(/들어온 돈이 없어/)).toBeInTheDocument()
  })

  it('추정 오차를 못 읽어도 기록 흐름표는 그대로다', () => {
    accuracyState = failed('503: down')
    renderPage()
    expect(flowTable()).toBeInTheDocument()
    expandProgressLines()
    expect(screen.getByText(/지난 오차: 데이터베이스 조회가 실패했습니다/)).toBeInTheDocument()
  })

  it('흐름표 금액을 누르면 그 자리에서 산식·포함·제외·구성·거래가 열린다', () => {
    renderPage()
    const table = flowTable()
    fireEvent.click(within(table).getByRole('button', { name: /^−?\s*미정/ }))
    const panel = screen.getByRole('region', { name: '미정 근거' })
    expect(within(table).getByRole('region', { name: '미정 근거' })).toBe(panel)
    expect(within(panel).getByText('산식')).toBeInTheDocument()
    expect(within(panel).getByText(/약정이 아닌 지출 중 조정 가능성을 아직 정하지 않은 것/)).toBeInTheDocument()
    expect(within(panel).getByText('포함하는 것')).toBeInTheDocument()
    expect(within(panel).getByText('빼는 것')).toBeInTheDocument()
    expect(within(panel).getByText(/원화가 아닌 거래 1건/)).toBeInTheDocument()
    expect(within(panel).getByText(/최근 6개 마감월 중앙값 50,000원, 차이 \+10,000원/)).toBeInTheDocument()
    expect(cubeCalls).toContainEqual(expect.objectContaining({ start_period: '2026-07', end_period: '2026-07', flow_row: 'undecided' }))

    const composition = within(panel).getByRole('list', { name: '카테고리·거래처 구성' })
    // 같은 거래처라도 카테고리가 다르면 다른 칸
    expect(within(composition).getAllByText('샘플 마트')).toHaveLength(2)
    fireEvent.click(within(composition).getAllByRole('button')[0])
    // T059: 거래 목록은 금액과 같은 흐름표 줄 조건(미정)으로 거른다
    expect(txCalls).toContainEqual(expect.objectContaining({ type: '지출', category_major: '샘플 식비', search: '샘플 마트', flow_row: 'undecided', start_date: '2026-07-01', end_date: '2026-07-31' }))
    const list = within(panel).getByRole('list', { name: '샘플 식비, 샘플 마트 거래' })
    // 검색이 부분 일치라도 거래처 이름이 정확히 같은 거래만 보인다
    expect(within(list).getAllByRole('listitem')).toHaveLength(2)
    expect(within(list).getAllByRole('button', { name: /거래 고치기/ })).toHaveLength(2)
    // 목록의 합계가 설명하는 금액과 같다는 것을 밝힌다
    expect(within(panel).getByText('아래 2건의 합계가 이 금액과 같습니다.')).toBeInTheDocument()
    expect(within(panel).queryByText(/흐름표 여러 줄에 걸쳐 있습니다/)).not.toBeInTheDocument()

    fireEvent.click(within(panel).getByRole('button', { name: '근거 닫기' }))
    expect(screen.queryByRole('region', { name: '미정 근거' })).not.toBeInTheDocument()
  })

  it('남은 돈에서 이루는 금액(수입)으로 옮겨 가고 수입 거래가 열린다', () => {
    renderPage()
    const table = flowTable()
    fireEvent.click(within(table).getByRole('button', { name: /남은 돈 \(들어온 돈 − 나간 돈\)/ }))
    const residual = screen.getByRole('region', { name: '남은 돈 근거' })
    expect(within(residual).getByText('들어온 돈 1,000,000원 − 나간 돈 550,000원 = +450,000원')).toBeInTheDocument()
    fireEvent.click(within(residual).getByRole('button', { name: '들어온 돈 내역 열기' }))
    const income = screen.getByRole('region', { name: '들어온 돈 근거' })
    expect(within(income).getByRole('list', { name: '수입 거래' })).toBeInTheDocument()
    expect(within(income).getByText(/흐름표는 2건인데 거래 목록은 1건/)).toBeInTheDocument()
    expect(txCalls).toContainEqual(expect.objectContaining({ type: '수입', flow_row: 'income_undetermined' }))
  })

  it('최근 12개월 추이에서 자료 없는 달과 가져오기 전 달을 0원과 구분한다', () => {
    renderPage()
    const table = trendTable()
    expect(within(table).getAllByText('자료 없음').length).toBe(5)
    expect(within(table).getAllByText(/자료 없음, 가져오기 전/).length).toBe(5)
    fireEvent.click(within(table).getByRole('button', { name: '2026-06' }))
    expect(screen.getByRole('heading', { name: '6월 돈의 흐름' })).toBeInTheDocument()
  })

  it('추정 숫자가 있어도 서버가 부분 합계라고 하면 전체 추정으로 부르지 않는다', () => {
    const projection = inProgressProjection()
    dashboardState = query({ data: { ...projection, completeness: {
      status: 'known_components_only', status_label: '일부 구성 요소만 반영', full_projection_available: false,
      amount_scope: 'known_components', basis: '합성',
      left_out: [{ component: 'loan', key: '1', name: '샘플 대출', reason_code: 'no_expense_line_in_recent_month', reason: '기록된 지출 줄이 없어 더하지 않았습니다.' }],
    } } })
    renderPage()
    expandProgressLines()
    expect(screen.getByText('! 전체 추정 아님')).toBeInTheDocument()
    expect(screen.getByText(/반영 가능한 항목의 부분 합계/)).toBeInTheDocument()
    expect(screen.getByText(/추정 기준일: 2026년 8월 14일/)).toBeInTheDocument()
    expect(screen.getByText(/샘플 대출: 기록된 지출 줄이 없어/)).toBeInTheDocument()
    expect(screen.getByText('금액 범위: 반영 가능한 구성 요소만의 부분 합계')).toBeInTheDocument()
  })

  it('빠진 조각의 대략 크기와 방향을 부호와 말로 보이고 일회성 제외 값을 함께 보인다', () => {
    const projection = inProgressProjection()
    dashboardState = query({ data: {
      ...projection,
      observed_one_off_net_expense: 500_000,
      projected_month_end_net_excluding_one_off: 1_900_000,
      completeness: {
        status: 'known_components_only', status_label: '일부 구성 요소만 반영', full_projection_available: false,
        amount_scope: 'known_components', basis: '합성',
        left_out: [
          { component: 'loan', key: '1', name: '샘플 대출', reason_code: 'component_not_estimated', reason: '월상환액 기록 없음',
            approx_amount: 250_000, approx_amount_basis: '직전 마감월 기록 상환', net_effect: 'lowers_net', net_effect_label: '반영되면 월말 값이 내려감' },
          { component: 'income_source', key: 'income:샘플', name: '샘플 입금처', reason_code: 'income_source_uncertain', reason: '확인 필요',
            approx_amount: 0, approx_amount_basis: '참고값 0원', net_effect: 'no_change', net_effect_label: '변화 없음' },
        ],
      },
    } })
    renderPage()
    expandProgressLines()
    expect(screen.getByText(/반영 시 약 −250,000원, 월말 값 내려감/)).toBeInTheDocument()
    expect(screen.getByText(/반영해도 남은 금액 0원, 변화 없음/)).toBeInTheDocument()
    expect(screen.getByText(/일회성 500,000원 제외 시/)).toBeInTheDocument()
    expect(screen.getByText('+1,900,000원')).toBeInTheDocument()
  })

  it('월중 시작과 기록 없는 달은 서버의 자료 범위에 따라 문자로 표시한다', () => {
    coverageState = readDataStatusFixture({ periods: [
      { ...readDataStatusFixture().data.periods[1], period: '2026-06', data_coverage: 'partial', data_coverage_reasons: ['first_month_starts_mid_month'] },
      { ...readDataStatusFixture().data.periods[0], data_coverage: 'no_transactions_observed' },
    ] })
    renderPage()
    const table = trendTable()
    expect(within(table).getByText(/^월중 시작/)).toBeInTheDocument()
    expect(within(table).getByText(/^거래 기록 없음/)).toBeInTheDocument()
    expect(screen.getByText(/거래 기록 없는 달은 추정이며 확인되지 않았습니다/)).toBeInTheDocument()
  })

  it('금액 근거의 월 비교는 중앙값과 다른 직전 월 기간·기준액·차이를 보인다', () => {
    renderPage()
    const table = flowTable()
    fireEvent.click(within(table).getByRole('button', { name: /^−?\s*미정/ }))
    expect(within(table).getByText(/기준 기간: 2026-01, 2026-02/)).toBeInTheDocument()
    expect(screen.getByText('최근 6개 마감월 중앙값 50,000원, 차이 +10,000원')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('combobox', { name: '비교 기준' }), { target: { value: 'previous_month' } })
    expect(comparisonCalls).toContainEqual({ period: '2026-07', baseline: 'previous_month' })
    expect(screen.getByText(/기준 기간: 2026-06/)).toBeInTheDocument()
    expect(screen.getByText('직전 월 75,000원, 차이 -15,000원')).toBeInTheDocument()
  })

  it('자료가 없으면 가져오기로 안내한다', () => {
    statusState = query(dataStatusFixture({
      as_of: { ...dataStatusFixture().as_of, transaction_as_of: null, last_closed_period: null, in_progress_period: null, first_transaction_date: null },
      closed_periods: [],
      in_progress_period: null,
    }))
    flowState = query({ contract: contractFixture(), items: [] })
    renderPage()
    expect(screen.getByText(/아직 가져온 거래가 없습니다/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '가져오기로 가기' })).toHaveAttribute('href', '/records/import')
  })

  it('조회에 실패하면 쉬운 말로 알리고 다시 시도할 수 있다', () => {
    statusState = failed('401: Invalid API key.')
    renderPage()
    expect(screen.getAllByText(/API 키가 없거나 맞지 않아/).length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: '다시 시도' })).toBeInTheDocument()
  })

  it('불러오는 동안 형태를 보존한 자리 표시를 보인다', () => {
    statusState = loading()
    flowState = loading()
    renderPage()
    expect(screen.getAllByRole('status').length).toBeGreaterThan(0)
  })
})
