import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { LoanItem } from '../../types/asset'
import { LoansPage } from '../../features/data/LoansPage'

const mutationMocks = vi.hoisted(() => ({
  updateLoanAccount: vi.fn(),
  patchRepayment: vi.fn(),
}))

const state = vi.hoisted(() => ({
  loans: [] as LoanItem[],
  loansLoading: false,
  commitments: 'ready' as 'ready' | 'loading' | 'failed',
}))

const activeAccount = {
  loan_account_id: 1,
  lender: '국민은행',
  product_name: '활성대출',
  display_name_user: null,
  display_name: '국민은행 활성대출',
  loan_kind: 'unknown',
  loan_start_date: null,
  loan_maturity_date: null,
  as_of_date: '2026-05-31',
  latest_snapshot_date: '2026-05-31',
  is_active: true,
  is_hidden: false,
  is_matured: false,
  is_stale: false,
  lifecycle_status: 'active',
  latest_balance: '10000000.00',
  last_observed_balance: '10000000.00',
  last_observed_principal: null,
  last_observed_snapshot_date: '2026-05-31',
  included_in_active_summary: true,
  excluded_from_summary_reason: null,
  stable_identity_status: 'stable_lender_product',
  stable_identity_reason: null,
  latest_interest_rate: '3.45',
}

const hiddenAccount = {
  ...activeAccount,
  loan_account_id: 2,
  lender: '종료은행',
  product_name: '완납대출',
  display_name: '종료은행 완납대출',
  is_active: false,
  is_hidden: true,
  lifecycle_status: 'user_hidden',
  latest_balance: '0.00',
  last_observed_balance: '0.00',
  included_in_active_summary: false,
  excluded_from_summary_reason: 'user_hidden',
}

const query = <T,>(data: T) => ({ data, isLoading: false, error: null, refetch: vi.fn() })

vi.mock('../../hooks/useTransactions', () => ({
  useLoanAccounts: (params?: { include_hidden?: boolean }) => {
    return query({ items: params?.include_hidden ? [activeAccount, hiddenAccount] : [activeAccount] })
  },
  useUpdateLoanAccountMetadata: () => ({
    mutateAsync: mutationMocks.updateLoanAccount.mockResolvedValue(activeAccount),
    isPending: false,
  }),
  useLoanTransactionMappings: () => query({ total: 0, page: 1, per_page: 40, items: [] }),
  useAcceptLoanSuggestions: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useBulkLinkTransactionsToLoan: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useLoanMerchantRules: () => query({ items: [] }),
  useUpsertLoanMerchantRule: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useApplyLoanMerchantRules: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useTransactionFilterOptions: () => query({}),
}))

vi.mock('../../hooks/useMetrics', () => ({
  useDataStatus: () => query({ in_progress_period: '2026-06', as_of: { last_closed_period: '2026-05' } }),
  useCommitments: () => state.commitments !== 'ready' ? { ...query(undefined), isLoading: state.commitments === 'loading', error: state.commitments === 'failed' ? new Error('500') : null } : query({ data: { items: [{ kind: 'loan', source_id: 1, history: { months: [
    { period: '2026-04', amount: 90_000, transaction_count: 1 }, { period: '2026-05', amount: 90_000, transaction_count: 1 }, { period: '2026-06', amount: 0, transaction_count: 0 },
  ], schedule: null } }] } }),
}))

vi.mock('../../hooks/useAssets', () => ({
  useLoanSummary: () => ({ ...query(state.loansLoading && state.loans.length === 0 ? undefined : { items: state.loans }), isLoading: state.loansLoading }),
  usePatchLoanRepaymentMetadata: () => ({ mutateAsync: mutationMocks.patchRepayment.mockResolvedValue({}), isPending: false }),
}))

vi.mock('../../hooks/useWriteAccess', () => ({ useWriteAccess: () => true }))

function renderPage() {
  return render(<MemoryRouter><LoansPage /></MemoryRouter>)
}

function openAccount(name = '국민은행 활성대출') {
  fireEvent.click(screen.getByRole('button', { name: `${name} 고치기` }))
}

describe('LoansPage', () => {
  beforeEach(() => {
    mutationMocks.updateLoanAccount.mockClear()
    mutationMocks.patchRepayment.mockClear()
    state.loansLoading = false
    state.commitments = 'ready'
    state.loans = [{ id: 9, lender: activeAccount.lender, product_name: activeAccount.product_name, loan_type: null, principal: null, balance: '10000000', interest_rate: null, monthly_payment: '90000', monthly_payment_source: 'estimated_from_linked_transactions', repayment_method: 'principal_interest', repayment_method_source: 'derived_from_loan_account', start_date: null, maturity_date: null }]
  })

  it('계좌를 숨김 처리하고 숨김 포함 목록에서 다시 표시할 수 있다', async () => {
    renderPage()
    openAccount()

    fireEvent.click(screen.getByRole('button', { name: '숨김' }))

    await waitFor(() => {
      expect(mutationMocks.updateLoanAccount).toHaveBeenCalledWith({
        loan_account_id: 1,
        lender: null,
        product_name: null,
        is_hidden: true,
      })
    })

    fireEvent.click(screen.getByLabelText('숨김 포함'))

    expect(screen.getByRole('heading', { name: '종료은행 완납대출' })).toBeInTheDocument()
    openAccount('종료은행 완납대출')
    fireEvent.click(screen.getByRole('button', { name: '다시 표시' }))

    await waitFor(() => {
      expect(mutationMocks.updateLoanAccount).toHaveBeenLastCalledWith({
        loan_account_id: 2,
        lender: null,
        product_name: null,
        is_hidden: false,
      })
    })
  })
  it('계좌명만 저장하면 상환 메타와 대출 구분을 보내지 않는다', async () => {
    renderPage()
    openAccount()
    fireEvent.change(screen.getByLabelText('대출 계좌명'), { target: { value: '새 이름' } })
    fireEvent.click(screen.getByRole('button', { name: '저장' }))
    await waitFor(() => expect(mutationMocks.updateLoanAccount).toHaveBeenCalledWith({ loan_account_id: 1, lender: null, product_name: null, display_name_user: '새 이름' }))
    expect(mutationMocks.patchRepayment).not.toHaveBeenCalled()
    expect(document.body.textContent).not.toContain('원원')
  })

  it('대출 구분만 저장해도 빈 수동 금액을 전송하지 않는다', async () => {
    renderPage()
    openAccount()
    fireEvent.change(screen.getByLabelText('대출 구분'), { target: { value: 'overdraft' } })
    fireEvent.click(screen.getByRole('button', { name: '저장' }))
    await waitFor(() => expect(mutationMocks.updateLoanAccount).toHaveBeenCalledWith({ loan_account_id: 1, lender: null, product_name: null, loan_kind: 'overdraft' }))
    expect(mutationMocks.patchRepayment).not.toHaveBeenCalled()
  })

  it('상환 방식만 수정하면 수동 월상환액을 보존한다', async () => {
    state.loans[0] = { ...state.loans[0], monthly_payment_source: 'manual', monthly_payment: '123456' }
    renderPage()
    openAccount()
    fireEvent.change(screen.getByLabelText('상환 방식'), { target: { value: 'interest_only' } })
    fireEvent.click(screen.getByRole('button', { name: '저장' }))
    await waitFor(() => expect(mutationMocks.patchRepayment).toHaveBeenCalledWith({ id: 9, data: { repayment_method: 'interest_only' } }))
    expect(mutationMocks.updateLoanAccount).not.toHaveBeenCalled()
  })

  it('빈 수동 입력 저장을 차단하고 자동 복귀는 명시적 모드로 전송한다', async () => {
    state.loans[0] = { ...state.loans[0], monthly_payment_source: 'manual', monthly_payment: null, repayment_method_source: 'manual' }
    renderPage()
    openAccount()
    fireEvent.change(screen.getByLabelText('수동 월상환액'), { target: { value: '10' } })
    fireEvent.change(screen.getByLabelText('수동 월상환액'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: '저장' }))
    expect(mutationMocks.patchRepayment).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText('월상환액 산정'), { target: { value: 'automatic' } })
    fireEvent.change(screen.getByLabelText('상환 방식'), { target: { value: 'automatic' } })
    fireEvent.click(screen.getByRole('button', { name: '저장' }))
    await waitFor(() => expect(mutationMocks.patchRepayment).toHaveBeenCalledWith({ id: 9, data: { monthly_payment_mode: 'automatic', repayment_method_mode: 'automatic' } }))
  })

  it('상환 응답이 늦게 와도 편집 중 계좌명과 기존 수동 금액을 함께 보존한다', async () => {
    const loan = { ...state.loans[0], monthly_payment_source: 'manual' as const, monthly_payment: '123456' }
    state.loans = []
    state.loansLoading = true
    const view = renderPage()
    openAccount()
    fireEvent.change(screen.getByLabelText('대출 계좌명'), { target: { value: '편집 중' } })
    state.loans = [loan]
    state.loansLoading = false
    view.rerender(<MemoryRouter><LoansPage /></MemoryRouter>)
    expect(screen.getByLabelText('대출 계좌명')).toHaveValue('편집 중')
    expect(screen.getByLabelText('수동 월상환액')).toHaveValue(123456)
    fireEvent.click(screen.getByRole('button', { name: '저장' }))
    await waitFor(() => expect(mutationMocks.updateLoanAccount).toHaveBeenCalled())
    expect(mutationMocks.patchRepayment).not.toHaveBeenCalled()
  })

  it('추정값 없음의 원인과 기록 월 근거를 표시한다', () => {
    state.loans[0] = { ...state.loans[0], monthly_payment: null, monthly_payment_missing_reason: 'insufficient_observations', monthly_payment_estimate_basis: 'median_closed_month_linked_repayments', monthly_payment_observation_months: ['2026-05'], monthly_payment_min_observations: 2, monthly_payment_estimate_window_start: '2026-01-01', monthly_payment_estimate_window_end: '2026-05-31' }
    renderPage()
    openAccount()
    expect(screen.getByText('끝난 달의 상환 기록이 부족합니다')).toBeInTheDocument()
    expect(screen.getByText('기록 1개월 / 최소 2개월 (2026-05)')).toBeInTheDocument()
    expect(screen.getByText('끝난 달마다 낸 순상환액의 중앙값')).toBeInTheDocument()
  })

  it('자동 설정으로 원복하면 저장을 끄고 되돌린 필드는 다른 메타 저장에서도 제외한다', async () => {
    renderPage()
    openAccount()
    const save = screen.getByRole('button', { name: '저장' })
    expect(save).toBeDisabled()
    fireEvent.change(screen.getByLabelText('월상환액 산정'), { target: { value: 'manual' } })
    expect(save).toBeDisabled()
    expect(screen.getByText('수동 월상환액을 0원 이상 입력하세요')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('수동 월상환액'), { target: { value: '150000' } })
    expect(save).toBeEnabled()
    fireEvent.change(screen.getByLabelText('월상환액 산정'), { target: { value: 'automatic' } })
    expect(save).toBeDisabled()
    fireEvent.change(screen.getByLabelText('상환 방식'), { target: { value: 'interest_only' } })
    fireEvent.change(screen.getByLabelText('상환 방식'), { target: { value: 'automatic' } })
    expect(save).toBeDisabled()
    fireEvent.change(screen.getByLabelText('대출 계좌명'), { target: { value: '이름만 변경' } })
    fireEvent.click(save)
    await waitFor(() => expect(mutationMocks.updateLoanAccount).toHaveBeenCalledWith({ loan_account_id: 1, lender: null, product_name: null, display_name_user: '이름만 변경' }))
    expect(mutationMocks.patchRepayment).not.toHaveBeenCalled()
  })

  it('저장된 수동 금액이 비어 있어도 다른 메타만 바꾸는 저장은 허용한다', async () => {
    state.loans[0] = { ...state.loans[0], monthly_payment_source: 'manual', monthly_payment: null }
    renderPage()
    openAccount()
    fireEvent.change(screen.getByLabelText('대출 계좌명'), { target: { value: '새 계좌명' } })
    expect(screen.getByRole('button', { name: '저장' })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: '저장' }))
    await waitFor(() => expect(mutationMocks.updateLoanAccount).toHaveBeenCalledWith({ loan_account_id: 1, lender: null, product_name: null, display_name_user: '새 계좌명' }))
    expect(mutationMocks.patchRepayment).not.toHaveBeenCalled()
  })

  it('대출마다 최근 12개월에 상환 거래가 연결된 달을 칸으로 보이고, 약정에 없는 계좌는 칸을 꾸며 내지 않는다', () => {
    renderPage()
    expect(screen.getByRole('img', { name: '국민은행 활성대출 최근 12개월 중 2개월 상환 거래 연결됨' })).toBeInTheDocument()
    fireEvent.click(screen.getByLabelText('숨김 포함'))
    expect(screen.queryByRole('img', { name: /종료은행/ })).not.toBeInTheDocument()
    expect(screen.getByText('약정에 없어 달별 기록을 보이지 않습니다')).toBeInTheDocument()
  })

  it('달별 기록과 상환 정보를 읽는 동안이나 읽지 못했을 때 없다고 말하지 않는다', () => {
    state.commitments = 'loading'
    state.loans = []
    state.loansLoading = true
    const { unmount } = renderPage()
    expect(screen.getByRole('list', { name: '대출 계좌' })).toBeInTheDocument()
    expect(screen.queryByText(/약정에 없어|상환 정보 없음|읽지 못했습니다/)).not.toBeInTheDocument()
    unmount()
    state.commitments = 'failed'
    renderPage()
    expect(screen.getByText('달별 기록을 읽지 못했습니다')).toBeInTheDocument()
    expect(screen.queryByText(/약정에 없어/)).not.toBeInTheDocument()
  })
})
