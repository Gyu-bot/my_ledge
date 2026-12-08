import { expectInfoTooltip } from '../expectInfoTooltip'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { CommitmentsPage } from '../../features/commitments/CommitmentsPage'
import { TransactionSheetContext } from '../../features/transactions/transactionSheetContext'
import { dataStatusFixture, failed, loading, query } from './metricsFixtures'
import { commitmentItem, commitmentsFixture, txFixture } from './workbenchFixtures'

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

// jsdom has no layout; render the actual Recharts SVG against a measured host.
afterEach(() => vi.restoreAllMocks())

beforeEach(() => {
  const measure = HTMLElement.prototype.getBoundingClientRect
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return this.classList.contains('recharts-responsive-container') ? new DOMRect(0, 0, 400, 40) : measure.call(this)
  })
  commitmentsState = query(commitmentsFixture())
  periodsAsked.length = 0
  detailIds.length = 0
  openTransaction.mockClear()
})

function commitmentTable() {
  return screen.getByRole('table', { name: '약정' })
}

function rowButtons() {
  return within(commitmentTable()).getAllByRole('button', { name: /약정 상세$/ })
}

function details(name: string) {
  fireEvent.click(within(commitmentTable()).getByRole('button', { name: `${name} 약정 상세` }))
  return within(commitmentTable()).getByRole('region', { name: `${name} 상세` })
}

describe('CommitmentsPage — 약정 현황', () => {
  it('기록된 월 부담 구성과 할부 로드맵을 40px 통합 표보다 먼저 보인다', () => {
    renderPage()
    expect(screen.getByRole('heading', { level: 1, name: '약정' })).toBeInTheDocument()
    const table = commitmentTable()
    const composition = screen.getByLabelText('기록된 월 부담 구성')
    expect(composition.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(composition).toHaveTextContent('대출₩450,000')
    expect(composition).toHaveTextContent('할부₩200,000')
    expect(composition).toHaveTextContent('정기 결제기록 없음월 금액 미기록 2개')
    expect(screen.getByText('₩650,000')).toBeInTheDocument()

    const roadmap = screen.getByRole('list', { name: '할부 진행 로드맵' })
    expect(roadmap.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(roadmap).getByText('기록 기준 진행률 83%')).toBeInTheDocument()
    expect(within(roadmap).getByText('마지막 회차 예정일 2026년 8월 15일')).toBeInTheDocument()
    expect(roadmap).not.toHaveTextContent(/전망|앞으로 생길 여유자금|예상 지급/)
    expect(rowButtons()).toHaveLength(5)
    expect(rowButtons()[0].closest('tr')).toHaveClass('h-10')
    expect(within(table).getByText('₩450,000')).toBeInTheDocument()
  })

  it('월 부담 근거, 주기, 남은 회차·종료, 조정 가능성은 행을 펼쳐 확인한다', () => {
    renderPage()
    const loan = within(details('샘플 대출'))
    expect(loan.getByText('대출 스냅샷의 월 상환액')).toBeInTheDocument()
    expect(loan.getByText('매월')).toBeInTheDocument()
    expect(loan.getByText(/만기 2030년 1월 10일/)).toBeInTheDocument()
    expect(loan.getByText(/보호 \(대출·할부는 끝날 때까지 고정\)/)).toBeInTheDocument()
    expect(loan.getByRole('link', { name: /대출 화면에서 열기/ })).toHaveAttribute('href', '/data/loans')

    const installment = within(details('샘플 할부'))
    expect(installment.getByText(/남은 회차 1회 \/ 전체 6회/)).toBeInTheDocument()
    expect(installment.getByText(/마지막 회차 예정일 2026년 8월 15일/)).toBeInTheDocument()
    expect(installment.getByText('할부 계획의 월 금액')).toBeInTheDocument()
    expect(installment.getByRole('link', { name: /할부 화면에서 열기/ })).toHaveAttribute('href', '/data/installments')

    const yearly = within(details('샘플 연간 구독'))
    expect(yearly.getByText(/매달 나가는 약정이 아니라 월 부담을 내지 않습니다/)).toBeInTheDocument()
    expect(yearly.getByRole('link', { name: /정기 지급 고치기/ })).toHaveAttribute('href', '/data/nature?tab=recurring&edit=7')
  })

  it('저장된 대출 추정값과 월 관측액을 구별하고 재계산 근거를 보인다', () => {
    commitmentsState = query(commitmentsFixture([commitmentItem({
      monthly_burden: 80,
      monthly_burden_source: 'estimated_from_linked_transactions',
      last_observed_amount: -60,
    })]))
    renderPage()
    expect(within(commitmentTable()).getByText('₩80')).toBeInTheDocument()
    expect(within(details('샘플 대출')).getByText(/저장된 자동 추정값 · 재계산 시 월 흐름표의 원화 대출 지급 순액 기준/)).toBeInTheDocument()
  })

  it('묶음 기록값의 미정과 거래별 상속 결과를 구분한다', () => {
    commitmentsState = query(commitmentsFixture([commitmentItem({
      kind: 'recurring', name: '합성 거래처 묶음', adjustability: 'undecided',
      category_commitment_member_counts: { protected: 2, adjustable: 1 },
    })]))
    renderPage()
    expect(within(commitmentTable()).getByText(/카테고리 묶음에서 상속 보호 2건, 조정 가능 1건/)).toBeInTheDocument()
    const row = details('합성 거래처 묶음')
    expect(row).toHaveTextContent('미정 (묶음에 기록된 값 없음)')
    expect(row).toHaveTextContent('카테고리 묶음에서 상속 보호 2건, 조정 가능 1건 (전체 기간)')
  })

  it('관측 상태를 세 상태와 두 보조 상태로 쉬운 말로 보이고 "미납"이라는 말을 쓰지 않는다', () => {
    renderPage()
    const list = commitmentTable()
    expect(within(list).getAllByText('관측됨')).toHaveLength(2)
    expect(within(list).getByText('주기상 있어야 하는데 관측 안 됨')).toBeInTheDocument()
    expect(within(list).getByText('거래는 있으나 연결 미확인')).toBeInTheDocument()
    expect(within(list).getByText('이 달에는 예정 없음')).toBeInTheDocument()
    expect(within(list).getByText('판단할 기록 없음')).toBeInTheDocument()
    expect(document.body).not.toHaveTextContent('미납')
    expect(screen.queryByText(/지급하지 않았다는 뜻은 아닙니다/)).not.toBeInTheDocument()
    expectInfoTooltip(screen.getByRole('button', { name: '약정 설명' }), '지급하지 않았다는 뜻이 아닙니다')
    expectInfoTooltip(within(details('샘플 할부 둘')).getByRole('button', { name: '주기상 있어야 하는데 관측 안 됨 설명' }), '지급하지 않았다는 뜻은 아닙니다')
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
    expect(within(installment).getByRole('link', { name: '할부 화면에서 연결' })).toHaveAttribute('href', '/data/installments?linked=unlinked')
  })

  it('관측 상태와 종류로 거르고, 끝난 약정을 따로 켤 수 있다', () => {
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: /^거래는 있으나 연결 미확인 1$/ }))
    expect(rowButtons()).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: '모든 상태' }))
    fireEvent.click(screen.getByRole('button', { name: '정기 결제' }))
    expect(rowButtons()).toHaveLength(2)
    fireEvent.click(screen.getByLabelText('끝난 약정도 보기 (1)'))
    expect(rowButtons()).toHaveLength(3)
    expect(rowButtons()[2]).toHaveTextContent('끝남')
  })

  it('달을 바꾸면 그 달의 관측을 다시 묻는다', () => {
    renderPage('/commitments?period=2026-06')
    expect(periodsAsked[periodsAsked.length - 1]).toBe('2026-06')
    fireEvent.change(screen.getByLabelText('관측을 볼 달'), { target: { value: '2026-04' } })
    expect(periodsAsked[periodsAsked.length - 1]).toBe('2026-04')
  })

  it('기록이 덜 된 약정이 있으면 이유와 고치러 갈 곳을 보인다', () => {
    renderPage()
    expect(screen.getByText(/주기나 조정 가능성이 기록되지 않은 약정이 있음 — 주기 미기록 1건/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /정기 지급의 주기·조정 가능성 정하러 가기/ })).toHaveAttribute('href', '/data/nature?tab=recurring')
  })

  it('약정이 없으면 등록 안내를 보인다', () => {
    commitmentsState = query(commitmentsFixture([]))
    renderPage()
    expect(screen.getByText(/기록된 약정이 없습니다/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '정기 지급 등록하러 가기' })).toHaveAttribute('href', '/data/nature?tab=recurring')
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
    expect(screen.getByText('약정 목록')).toBeInTheDocument()
    expect(screen.queryByRole('table', { name: '약정' })).not.toBeInTheDocument()
  })
})

it('확인 대기 필터는 끝난 약정도 포함하고 기존 편집 화면으로 연결한다', () => {
  const data = commitmentsFixture()
  const pending = data.data.items.find((item) => item.commitment_key === 'recurring:9')!
  pending.needs_attribute_confirmation = true
  data.data.pending_confirmation_count = 1
  commitmentsState = query(data)
  renderPage()
  fireEvent.click(screen.getByLabelText('확인 필요한 약정만 보기 (1)'))
  expect(rowButtons()).toHaveLength(1)
  const list = details('샘플 끝난 구독')
  expect(within(list).getByText('확인 필요')).toBeInTheDocument()
  expect(within(list).getByRole('link', { name: '주기·금액 확인하기' })).toHaveAttribute('href', '/data/nature?tab=recurring&edit=9')
})

it('부담이 음수로 기록되면 막대 설명과 표에 부호를 유지하고, 날짜·회차 누락은 추정하지 않는다', () => {
  const data = commitmentsFixture([
    commitmentItem({ kind: 'recurring', name: '샘플 환급', monthly_burden: -20_000, monthly_burden_basis: 'last_observed_closed_month' }),
    commitmentItem({ commitment_key: 'installment:5', kind: 'installment', name: '샘플 날짜 미기록', end_date: null, total_count: null, remaining_count: null, monthly_burden: null }),
  ])
  data.data.totals.monthly_burden_recorded = -20_000
  commitmentsState = query(data)
  renderPage()
  expect(screen.getByLabelText('기록된 월 부담 구성')).toHaveTextContent('정기 결제-₩20,000')
  expect(within(commitmentTable()).getByText('-₩20,000')).toBeInTheDocument()
  const roadmap = within(screen.getByRole('list', { name: '할부 진행 로드맵' }))
  expect(roadmap.getByText('마지막 회차 예정일 기록 없음')).toBeInTheDocument()
  expect(roadmap.getByText('진행률 계산 보류')).toBeInTheDocument()
})
