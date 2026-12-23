import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { transactionApi } from '../../api/transactions'
import { InstallmentsPage } from '../../features/data/InstallmentsPage'
import type { InstallmentPlanCandidate, InstallmentTransactionMappingItem } from '../../types/transaction'

const access = vi.hoisted(() => ({ write: true }))
vi.mock('../../hooks/useWriteAccess', () => ({ useWriteAccess: () => access.write }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const candidate: InstallmentPlanCandidate = {
  series_key: 'b'.repeat(64), observed_count: 3, first_observed_date: '2030-01-04',
  last_observed_date: '2030-03-04', first_payment_date: '2030-01-04', payment_method: '합성카드',
  merchant: '합성후보', monthly_amount: 30500, transaction_ids: [6, 7, 8],
  starts_at_data_window_edge: false, review_status: 'pending',
}
function row(id: number): InstallmentTransactionMappingItem {
  return {
    transaction_id: id, date: '2030-01-04', time: '09:00:00', type: '지출',
    effective_category_major: '기타', effective_category_minor: null,
    description: '할부', merchant: `합성거래${id}`, amount: -30200, currency: 'KRW',
    payment_method: '카드', memo: null, link: null,
  }
}
function setup() {
  vi.spyOn(transactionApi, 'installmentPlans').mockResolvedValue({ items: [] })
  const candidates = vi.spyOn(transactionApi, 'installmentPlanCandidates').mockResolvedValue({ items: [candidate] })
  const mappings = vi.spyOn(transactionApi, 'installmentTransactionMappings').mockResolvedValue({
    total: 2, page: 1, per_page: 40, items: [row(1), row(2)],
  })
  vi.spyOn(transactionApi, 'installmentTransactionSuggestions').mockResolvedValue({ total: 0, page: 1, per_page: 10, items: [] })
  const review = vi.spyOn(transactionApi, 'reviewInstallmentCompletion').mockResolvedValue({ updated: 2 })
  return { candidates, mappings, review }
}
function openPage(query = 'tab=links&linked=unlinked&unconfirmed_only=1') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(<QueryClientProvider client={client}>
    <MemoryRouter initialEntries={[`/cleanup/installments?${query}`]}><InstallmentsPage /></MemoryRouter>
  </QueryClientProvider>)
  return client
}
const skip = '이미 끝남'
afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks(); vi.unstubAllGlobals(); access.write = true })

describe('T077 과거 할부 등록 생략', () => {
  it('uses the completion API and a separate completed-only listing', async () => {
    const fetcher = vi.fn().mockImplementation(async () => new Response('{}'))
    vi.stubGlobal('fetch', fetcher)
    const data = { action: 'restore' as const, transaction_ids: [1, 2] }
    await transactionApi.reviewInstallmentCompletion(data)
    await transactionApi.installmentTransactionMappings({ completed_only: true, page: 2, per_page: 40 })
    expect(fetcher).toHaveBeenNthCalledWith(1, '/api/v1/installment-completion-reviews',
      expect.objectContaining({ method: 'PUT', body: JSON.stringify(data) }))
    expect(new Headers(fetcher.mock.calls[0][1].headers).get('Content-Type')).toBe('application/json')
    expect(fetcher).toHaveBeenNthCalledWith(2, '/api/v1/installment-transaction-links?completed_only=true&page=2&per_page=40', expect.any(Object))
  })

  it('confirms only the selected unconfirmed transactions and refreshes counts and lists', async () => {
    const { mappings, review } = setup()
    const client = openPage()
    client.setQueryData(['read', 'hygiene-summary'], { stale: true })
    fireEvent.click(await screen.findByRole('checkbox', { name: '이 쪽 모두 고르기' }))
    fireEvent.click(screen.getByRole('button', { name: skip }))
    const dialog = screen.getByRole('alertdialog', { name: skip })
    expect(dialog).toHaveTextContent('계획과 회차를 만들지 않습니다')
    fireEvent.click(within(dialog).getByRole('button', { name: '취소' }))
    expect(review).not.toHaveBeenCalled()
    mappings.mockResolvedValue({ total: 0, page: 1, per_page: 40, items: [] })
    fireEvent.click(screen.getByRole('button', { name: skip }))
    fireEvent.click(screen.getByRole('button', { name: '2건 등록하지 않기' }))
    await waitFor(() => expect(review).toHaveBeenCalledWith({ action: 'complete', transaction_ids: [1, 2] }))
    expect(await screen.findByText('미확인 표시가 남은 할부 거래가 없습니다.')).toBeVisible()
    expect(client.getQueryState(['read', 'hygiene-summary'])?.isInvalidated).toBe(true)
    expect(screen.queryByText('2건 선택됨')).not.toBeInTheDocument()
  })

  it('sends the observed series without a plan or a not-installment dismissal', async () => {
    const { candidates, review } = setup()
    const create = vi.spyOn(transactionApi, 'createPlanFromCandidate')
    const dismiss = vi.spyOn(transactionApi, 'reviewInstallmentCandidate')
    openPage('tab=plans')
    fireEvent.click(await screen.findByRole('button', { name: skip }))
    expect(screen.getByRole('alertdialog')).toHaveTextContent('합성후보 · 2030-01-04 ~ 2030-03-04')
    expect(review).not.toHaveBeenCalled()
    candidates.mockResolvedValue({ items: [] })
    review.mockResolvedValue({ updated: 3 })
    fireEvent.click(screen.getByRole('button', { name: '3건 등록하지 않기' }))
    await waitFor(() => expect(review).toHaveBeenCalledWith({ action: 'complete', transaction_ids: [6, 7, 8], series_key: candidate.series_key }))
    expect(await screen.findByText('새로 확인할 할부 거래가 없습니다.')).toBeVisible()
    expect(create).not.toHaveBeenCalled()
    expect(dismiss).not.toHaveBeenCalled()
  })

  it('does not carry a confirmed plan draft to another series with the same key', async () => {
    const { candidates, review } = setup()
    openPage('tab=plans')
    fireEvent.click(await within(await screen.findByRole('list', { name: '확인할 할부 거래' })).findByRole('button', { name: '계획 만들기' }))
    fireEvent.change(await screen.findByPlaceholderText('총 횟수 입력'), { target: { value: '6' } })
    fireEvent.click(screen.getByRole('checkbox', { name: /이 계획의 회차에 연결/ }))
    expect(screen.getByRole('button', { name: '계획 만들고 3건 연결' })).toBeEnabled()
    candidates.mockResolvedValue({ items: [{ ...candidate, transaction_ids: [10, 11, 12],
      first_payment_date: '2031-01-04', first_observed_date: '2031-01-04', last_observed_date: '2031-03-04' }] })
    review.mockResolvedValue({ updated: 3 })
    fireEvent.click(screen.getByRole('button', { name: skip }))
    fireEvent.click(screen.getByRole('button', { name: '3건 등록하지 않기' }))
    expect(await screen.findByText(/2031년 1월 4일/)).toBeVisible()
    expect(screen.queryByPlaceholderText('총 횟수 입력')).not.toBeInTheDocument()
    fireEvent.click(within(screen.getByRole('list', { name: '확인할 할부 거래' })).getByRole('button', { name: '계획 만들기' }))
    expect(await screen.findByDisplayValue('2031-01-04')).toBeVisible()
    expect(screen.getByPlaceholderText('총 횟수 입력')).toHaveValue(null)
    expect(screen.getByRole('checkbox', { name: /이 계획의 회차에 연결/ })).not.toBeChecked()
    expect(screen.getByRole('button', { name: '계획 만들고 3건 연결' })).toBeDisabled()
  })

  it('restores only the current page selection without leaking link filters', async () => {
    const { mappings, review } = setup()
    mappings.mockImplementation(async ({ page = 1, per_page = 40 } = {}) => ({
      page, per_page, total: 42, items: page === 1 ? [row(1)] : [row(2), row(3)],
    }))
    openPage('tab=completed&linked=unlinked&unconfirmed_only=1&search=old')
    fireEvent.click(await screen.findByRole('checkbox', { name: '2030-01-04 합성거래1 선택' }))
    fireEvent.click(screen.getByRole('button', { name: '다음' }))
    fireEvent.click(await screen.findByRole('checkbox', { name: '2030-01-04 합성거래2 선택' }))
    expect(screen.getByText('1건 선택됨')).toBeVisible()
    fireEvent.click(screen.getByRole('checkbox', { name: '2030-01-04 합성거래3 선택' }))
    expect(mappings).toHaveBeenCalledWith({ completed_only: true, page: 2, per_page: 40 })
    fireEvent.click(screen.getByRole('button', { name: '되돌리기' }))
    mappings.mockResolvedValue({ total: 0, page: 1, per_page: 40, items: [] })
    expect(screen.getByRole('alertdialog')).toHaveTextContent('합성거래2')
    expect(screen.getByRole('alertdialog')).not.toHaveTextContent('합성거래1')
    fireEvent.click(screen.getByRole('button', { name: '2건 되돌리기' }))
    await waitFor(() => expect(review).toHaveBeenCalledWith({ action: 'restore', transaction_ids: [2, 3] }))
    await waitFor(() => expect(screen.queryByText('2건 선택됨')).not.toBeInTheDocument())
    expect(screen.getByText('등록하지 않은 할부 거래가 없습니다.')).toBeVisible()
  })

  it('refreshes and clears outdated targets when a review conflicts', async () => {
    const { mappings, review } = setup()
    review.mockRejectedValue(new Error('409: stale'))
    openPage()
    fireEvent.click(await screen.findByRole('checkbox', { name: '합성거래1 선택' }))
    fireEvent.click(screen.getByRole('button', { name: skip }))
    mappings.mockResolvedValue({ total: 1, page: 1, per_page: 40, items: [row(2)] })
    fireEvent.click(screen.getByRole('button', { name: '1건 등록하지 않기' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('처리하지 못했습니다', expect.objectContaining({ description: expect.stringContaining('다시 선택') })))
    expect(screen.queryByText('합성거래1')).not.toBeInTheDocument()
    expect(screen.queryByText('1건 선택됨')).not.toBeInTheDocument()
  })

  it('guards discovery, unconfirmed selection and restore in read-only mode', async () => {
    access.write = false
    const { review } = setup()
    openPage()
    expect(await screen.findByRole('checkbox', { name: '이 쪽 모두 고르기' })).toBeDisabled()
    fireEvent.mouseDown(screen.getByRole('tab', { name: '진행 중인 할부' }), { button: 0 })
    expect(await screen.findByRole('button', { name: skip })).toBeDisabled()
    fireEvent.mouseDown(screen.getByRole('tab', { name: '등록하지 않은 할부' }), { button: 0 })
    expect(await screen.findByRole('checkbox', { name: '2030-01-04 합성거래1 선택' })).toBeDisabled()
    expect(review).not.toHaveBeenCalled()
  })
})
