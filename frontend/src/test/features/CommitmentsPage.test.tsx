import { expectInfoTooltip } from '../expectInfoTooltip'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { CommitmentsPage } from '../../features/commitments/CommitmentsPage'
import { TransactionSheetContext } from '../../features/transactions/transactionSheetContext'
import { dataStatusFixture, failed, loading, query } from './metricsFixtures'
import { commitmentItem, commitmentsFixture, scheduleFixture, txFixture } from './workbenchFixtures'

let commitmentsState: ReturnType<typeof query> | ReturnType<typeof failed> | ReturnType<typeof loading>
const periodsAsked: Array<string | null> = []
const detailIds: number[] = []
const openTransaction = vi.fn()

vi.mock('../../hooks/useMetrics', () => ({
  useDataStatus: () => query(dataStatusFixture()),
  useCommitments: (period: string | null) => {
    periodsAsked.push(period)
    return commitmentsState
  },
}))

vi.mock('../../api/transactions', () => ({
  transactionApi: {
    detail: (id: number) => {
      detailIds.push(id)
      return Promise.resolve(txFixture(id, { merchant: `샘플 할부처 ${id}` }))
    },
  },
}))

function renderPage(path = '/commitments') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <TransactionSheetContext.Provider value={openTransaction}><CommitmentsPage /></TransactionSheetContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  commitmentsState = query(commitmentsFixture())
  periodsAsked.length = 0
  detailIds.length = 0
  openTransaction.mockClear()
})

const list = (name: string) => screen.getByRole('list', { name })
const rowButtons = () => screen.queryAllByRole('button', { name: /약정 상세$/ })
const row = (name: string) => screen.getByRole('button', { name: `${name} 약정 상세` }).closest('li') as HTMLElement

function details(name: string) {
  fireEvent.click(screen.getByRole('button', { name: `${name} 약정 상세` }))
  return screen.getByRole('region', { name: `${name} 상세` })
}

describe('CommitmentsPage — 약정', () => {
  it('대출·끝이 있는 약정·계속되는 약정을 나눠 보이고 구역별 월 금액을 서버 값으로 보인다', () => {
    renderPage()
    expect(screen.getByRole('heading', { level: 1, name: '약정' })).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual(['대출', '끝이 있는 약정', '계속되는 약정'])
    const summary = screen.getByLabelText('약정 요약')
    expect(summary).toHaveTextContent('대출 월 상환액450,000원')
    expect(summary).toHaveTextContent('끝이 있는 약정의 월 금액200,000원')
    // 월 금액이 하나도 없는 구역은 0원으로 적지 않고 칸을 숨긴다
    expect(summary).not.toHaveTextContent('계속되는 약정')
    expect(summary).toHaveTextContent('7월에 기록된 약정 지급450,000원')
    expect(within(list('대출')).getByText('샘플 대출')).toBeInTheDocument()
    expect(within(list('끝이 있는 약정')).getAllByRole('button', { name: /약정 상세$/ })).toHaveLength(2)
    expect(within(list('계속되는 약정')).getAllByRole('button', { name: /약정 상세$/ })).toHaveLength(2)
    expect(document.body).not.toHaveTextContent(/앞으로 생길 여유자금|예상 지급|다음 결제/)
  })

  it('대출 기간을 달마다 한 칸으로 나누고 칸의 뜻과 개월 수를 글로도 알린다', () => {
    renderPage()
    const loan = row('샘플 대출')
    expect(loan).toHaveTextContent('연 3.5%')
    const grid = within(loan).getByRole('img', { name: /샘플 대출 전체 51개월 중 10개월 지남/ })
    expect(grid).toHaveAccessibleName(/상환 거래 연결됨 6개월, 거래 기록 시작 전 2개월, 연결된 거래 없음 1개월, 아직 판단할 수 없음 1개월, 남은 기간 41개월/)
    expect(grid.querySelectorAll('[data-state]')).toHaveLength(51)
    expect(grid.querySelectorAll('[data-state="linked"]')).toHaveLength(6)
    expect(grid.querySelector('[data-state="not_linked"]')).toHaveAttribute('data-tip', '2026년 5월, 연결된 거래 없음')
    expect(loan).toHaveTextContent('원리금균등 2030년 1월 만기')
    expect(loan).toHaveTextContent('2026년 6월 30일 잔액9,000,000원')
    expect(within(screen.getByRole('list', { name: '칸 색 설명' })).getAllByRole('listitem')).toHaveLength(5)
  })

  it('한도 대출과 기간 기록이 없는 대출은 칸 대신 이유와 잔액을 보인다', () => {
    const none = (unavailable_reason: 'revolving_loan' | 'loan_dates_not_recorded') => ({ months: [], schedule: { basis: 'none' as const, basis_label: '', unavailable_reason, first_period: null, last_period: null, total_count: null, elapsed_count: null, remaining_count: null, counts_by_state: {}, slots: [] } })
    commitmentsState = query(commitmentsFixture([
      commitmentItem({ name: '샘플 한도', loan_kind: 'overdraft', monthly_burden: null, loan_balance: 700_000, loan_balance_as_of: '2026-07-31', history: none('revolving_loan') }),
      commitmentItem({ commitment_key: 'loan:2', name: '샘플 날짜 없는 대출', end_date: null, monthly_burden: null, history: none('loan_dates_not_recorded') }),
    ]))
    renderPage()
    expect(row('샘플 한도')).toHaveTextContent('월 상환 회차가 없어 칸으로 나누지 않습니다.700,000원2026년 7월 31일 잔액')
    // 금리 기록이 없으면 뱃지를 붙이지 않는다
    expect(row('샘플 날짜 없는 대출')).not.toHaveTextContent('연 ')
    expect(row('샘플 날짜 없는 대출')).toHaveTextContent('시작일이나 만기일 기록이 없어 칸으로 나누지 않습니다.')
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
  })

  it('할부 회차와 정기 지급 12개월을 칸으로 보이고 연결이 없는 회차를 글로 알린다', () => {
    renderPage()
    const installment = row('샘플 할부')
    expect(within(installment).getByRole('img')).toHaveAccessibleName('샘플 할부 6회 중 5회 지남, 3·5회차 연결된 거래 없음')
    expect(installment).toHaveTextContent('! 3·5회차 연결된 거래 없음')
    expect(installment).toHaveTextContent('5 / 6회1회 남음')
    const yearly = within(row('샘플 연간 구독')).getByRole('img')
    expect(yearly).toHaveAccessibleName('샘플 연간 구독 최근 12개월 중 1개월 기록 있음')
    expect(yearly.querySelectorAll('i')).toHaveLength(12)
    expect(yearly.querySelector('[data-tone="on"]')).toHaveAttribute('data-tip', '2026년 3월, 90,000원, 1건')
    expect(yearly.querySelector('[data-tip="2025년 12월, 거래 기록 시작 전"]')).not.toBeNull()
  })

  it('모든 종류와 상태의 약정은 정확히 한 구역에 한 번 나온다', () => {
    const states = ['observed', 'expected_not_observed', 'unlinked_transaction_present', 'not_expected', 'not_determinable'] as const
    const items = states.flatMap((state, index) => [
      commitmentItem({ commitment_key: `loan:${index}`, name: `대출 ${state}`, state }),
      commitmentItem({ commitment_key: `installment:${index}`, kind: 'installment', name: `할부 ${state}`, state, history: { months: [], schedule: scheduleFixture('installment_plan', '2026-06', 'lr') } }),
      commitmentItem({ commitment_key: `recurring:${index}`, kind: 'recurring', name: `기한 ${state}`, state }),
      commitmentItem({ commitment_key: `recurring:1${index}`, kind: 'recurring', name: `계속 ${state}`, state, end_date: null }),
    ])
    commitmentsState = query(commitmentsFixture(items))
    renderPage()
    for (const item of items) expect(screen.getAllByRole('button', { name: `${item.name} 약정 상세` })).toHaveLength(1)
    expect(within(list('대출')).getAllByRole('button', { name: /상세$/ })).toHaveLength(5)
    expect(within(list('끝이 있는 약정')).getAllByRole('button', { name: /상세$/ })).toHaveLength(10)
    expect(within(list('계속되는 약정')).getAllByRole('button', { name: /상세$/ })).toHaveLength(5)
  })

  it('월 부담 근거, 주기, 남은 회차·종료, 조정 가능성은 행을 펼쳐 확인한다', () => {
    renderPage()
    const loan = within(details('샘플 대출'))
    expect(loan.getByText('대출 스냅샷의 월 상환액')).toBeInTheDocument()
    expect(loan.getByText('매월')).toBeInTheDocument()
    expect(loan.getByText(/만기 2030년 1월 10일/)).toBeInTheDocument()
    expect(loan.getByText(/보호 \(대출·할부는 끝날 때까지 고정\)/)).toBeInTheDocument()
    expect(loan.getByRole('link', { name: /대출 연결에서 열기/ })).toHaveAttribute('href', '/cleanup/loans')

    const installment = within(details('샘플 할부'))
    expect(installment.getByText(/남은 회차 1회 \/ 전체 6회/)).toBeInTheDocument()
    expect(installment.getByText(/마지막 회차 예정일 2026년 8월 15일/)).toBeInTheDocument()
    expect(installment.getByText('할부 계획의 월 금액')).toBeInTheDocument()
    expect(installment.getByText('남은 금액 (계산값)').nextSibling).toHaveTextContent('120,000원 × 남은 1회 = 120,000원')
    expect(installment.getByRole('link', { name: /할부 연결에서 열기/ })).toHaveAttribute('href', '/cleanup/installments')

    const yearly = within(details('샘플 연간 구독'))
    expect(yearly.getByText(/매달 나가는 약정이 아니라 월 부담을 내지 않습니다/)).toBeInTheDocument()
    expect(yearly.getByRole('link', { name: /정기 지급 고치기/ })).toHaveAttribute('href', '/cleanup/recurring?edit=7')
  })

  it('저장된 대출 추정값과 월 기록액을 구별하고 재계산 근거를 보인다', () => {
    commitmentsState = query(commitmentsFixture([commitmentItem({
      monthly_burden: 80,
      monthly_burden_source: 'estimated_from_linked_transactions',
      last_observed_amount: -60,
    })]))
    renderPage()
    expect(within(row('샘플 대출')).getByText('80원')).toBeInTheDocument()
    expect(within(details('샘플 대출')).getByText(/저장된 자동 추정값, 재계산 시 월 흐름표의 원화 대출 지급 순액 기준/)).toBeInTheDocument()
  })

  it('묶음 기록값의 미정과 거래별 상속 결과를 구분한다', () => {
    commitmentsState = query(commitmentsFixture([commitmentItem({
      kind: 'recurring', name: '합성 거래처 묶음', end_date: null, adjustability: 'undecided',
      category_commitment_member_counts: { protected: 2, adjustable: 1 },
    })]))
    renderPage()
    expect(within(row('합성 거래처 묶음')).getByText(/카테고리 묶음에서 상속 보호 2건, 조정 가능 1건/)).toBeInTheDocument()
    const opened = details('합성 거래처 묶음')
    expect(opened).toHaveTextContent('미정 (묶음에 기록된 값 없음)')
    expect(opened).toHaveTextContent('카테고리 묶음에서 상속 보호 2건, 조정 가능 1건 (전체 기간)')
  })

  it('기록 상태를 세 상태와 두 보조 상태로 쉬운 말로 보이고 "미납"이라는 말을 쓰지 않는다', () => {
    renderPage()
    const states = screen.getByRole('group', { name: '기록 상태로 거르기' })
    expect(within(states).getAllByRole('button').map((button) => button.getAttribute('aria-label') ?? button.textContent)).toEqual([
      '모든 상태5', '기록 있음 1', '주기상 있어야 하는데 기록 없음 1', '거래는 있으나 연결 미확인 1', '이 달에는 예정 없음 1', '판단할 기록 없음 1'])
    expect(within(list('계속되는 약정')).getByText('이 달에는 예정 없음')).toBeInTheDocument()
    expect(within(list('계속되는 약정')).getByText('판단할 기록 없음')).toBeInTheDocument()
    expect(document.body).not.toHaveTextContent('미납')
    expect(screen.queryByText(/지급하지 않았다는 뜻은 아닙니다/)).not.toBeInTheDocument()
    expectInfoTooltip(screen.getByRole('button', { name: '약정 설명' }), '지급하지 않았다는 뜻이 아닙니다')
    expectInfoTooltip(within(details('샘플 할부 둘')).getByRole('button', { name: '주기상 있어야 하는데 기록 없음 설명' }), '지급하지 않았다는 뜻은 아닙니다')
  })

  it('"연결 미확인"에서 해당 거래 목록을 열고 그 자리에서 고치거나 할부 화면으로 갈 수 있다', async () => {
    renderPage()
    const installment = details('샘플 할부')
    fireEvent.click(within(installment).getByRole('button', { name: '연결 미확인 거래 2건 보기' }))
    const rows = await within(installment).findByRole('list', { name: '샘플 할부 연결 미확인 거래' })
    await waitFor(() => expect(within(rows).getAllByRole('listitem')).toHaveLength(2))
    expect(detailIds.sort()).toEqual([601, 602])
    expect(within(rows).getByText('샘플 할부처 601')).toBeInTheDocument()
    const trigger = within(rows).getByRole('button', { name: /샘플 할부처 601.*거래 고치기/ })
    fireEvent.click(trigger)
    expect(openTransaction).toHaveBeenCalledWith({ id: 601, trigger })
    expect(within(installment).getByRole('link', { name: '할부 연결에서 연결하기' })).toHaveAttribute('href', '/cleanup/installments?linked=unlinked')
  })

  it('기록 상태와 종류로 거르고, 끝난 약정을 따로 켤 수 있다', () => {
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: /^거래는 있으나 연결 미확인 1$/ }))
    expect(rowButtons()).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: /^모든 상태/ }))
    fireEvent.change(screen.getByLabelText('종류로 거르기'), { target: { value: 'recurring' } })
    expect(rowButtons()).toHaveLength(2)
    fireEvent.click(screen.getByLabelText('끝난 약정도 보기 (1)'))
    expect(rowButtons()).toHaveLength(3)
    expect(row('샘플 끝난 구독')).toHaveTextContent('끝남')
  })

  it('달을 바꾸면 그 달의 기록을 다시 묻는다', () => {
    renderPage('/commitments?period=2026-06')
    expect(periodsAsked[periodsAsked.length - 1]).toBe('2026-06')
    fireEvent.change(screen.getByLabelText('기록을 볼 달'), { target: { value: '2026-04' } })
    expect(periodsAsked[periodsAsked.length - 1]).toBe('2026-04')
  })

  it('기록이 덜 된 약정이 있으면 이유와 고치러 갈 곳을 보인다', () => {
    renderPage()
    expect(screen.getByText(/주기나 조정 가능성이 기록되지 않은 약정이 있음 \(주기 미기록 1건/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '정기 지급 정하기' })).toHaveAttribute('href', '/cleanup/recurring')
  })

  it('약정이 없으면 등록 안내를 보인다', () => {
    commitmentsState = query(commitmentsFixture([]))
    renderPage()
    expect(screen.getByText(/기록된 약정이 없습니다/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '정기 지급 등록하기' })).toHaveAttribute('href', '/cleanup/recurring')
  })

  it('읽기 실패는 쉬운 말과 다시 시도로 보인다', () => {
    commitmentsState = failed('401: no key')
    renderPage()
    expect(screen.getByText('API 키가 없거나 맞지 않아 자료를 읽지 못했습니다.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /다시 시도/ })).toBeInTheDocument()
  })

  it('불러오는 동안 자리표시를 보인다', () => {
    commitmentsState = loading()
    renderPage()
    expect(screen.getByRole('status', { name: '약정을 불러오는 중' })).toBeInTheDocument()
    expect(rowButtons()).toHaveLength(0)
  })
})

it('확인 대기 필터는 끝난 약정도 포함하고 기존 편집 화면으로 연결한다', () => {
  const data = commitmentsFixture()
  const pending = data.data.items.find((item) => item.commitment_key === 'recurring:9')!
  pending.needs_attribute_confirmation = true
  data.data.pending_confirmation_count = 1
  commitmentsState = query(data)
  renderPage()
  fireEvent.click(screen.getByLabelText('확인 필요한 약정만 (1)'))
  expect(rowButtons()).toHaveLength(1)
  const opened = details('샘플 끝난 구독')
  expect(within(opened).getByRole('link', { name: '주기·금액 확인하기' })).toHaveAttribute('href', '/cleanup/recurring?edit=9')
})

it('부담이 음수로 기록되면 부호를 유지하고, 날짜·회차 누락은 추정하지 않는다', () => {
  commitmentsState = query(commitmentsFixture([
    commitmentItem({ kind: 'recurring', name: '샘플 환급', end_date: null, monthly_burden: -20_000, monthly_burden_basis: 'last_observed_closed_month' }),
    commitmentItem({ commitment_key: 'installment:5', kind: 'installment', name: '샘플 날짜 미기록', end_date: null, total_count: null, remaining_count: null, monthly_burden: null, last_observed_amount: null }),
  ]))
  renderPage()
  expect(screen.getByLabelText('약정 요약')).toHaveTextContent('계속되는 약정의 월 금액-20,000원')
  expect(row('샘플 환급')).toHaveTextContent('-20,000원')
  expect(row('샘플 날짜 미기록')).toHaveTextContent('회차 기록이 없어 칸으로 나누지 않습니다.')
  expect(row('샘플 날짜 미기록')).toHaveTextContent('기록 없음')
  expect(details('샘플 날짜 미기록')).not.toHaveTextContent('계산값')
})
