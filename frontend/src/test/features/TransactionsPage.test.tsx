import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { Link, MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { TransactionsPage } from '../../features/data/TransactionsPage'
import { TransactionSheetProvider } from '../../features/transactions/TransactionSheetHost'
import type { TransactionNature } from '../../types/nature'
import type { TransactionListParams, TransactionListSummary, TransactionResponse } from '../../types/transaction'

const mocks = vi.hoisted(() => ({
  bulkUpdate: vi.fn(),
  update: vi.fn(),
  bulkDeletePreview: vi.fn(),
  bulkDelete: vi.fn(),
  bulkRestorePreview: vi.fn(),
  bulkRestore: vi.fn(),
  bulkAdjustability: vi.fn(),
  bulkPurpose: vi.fn(),
  write: true,
  listError: null as Error | null,
  setAdjustability: vi.fn(),
  listCalls: [] as unknown[],
  rows: [] as TransactionResponse[],
  summary: undefined as TransactionListSummary | undefined,
  createEvent: vi.fn(),
  editMembers: vi.fn(),
}))

function tx(overrides: Partial<TransactionResponse> = {}): TransactionResponse {
  return {
    id: 1, date: '2026-06-09', time: '12:00:00', type: '지출', type_original: overrides.type ?? '지출', type_user: null, category_major: '식비', category_minor: '배달', category_major_user: null, category_minor_user: null,
    effective_category_major: '식비', effective_category_minor: '배달', description: '샘플배달-원본', merchant: '샘플배달', amount: -23000, currency: 'KRW',
    payment_method: '카드 A', memo: null, is_deleted: false, merged_into_id: null, is_edited: false, source: 'import', created_at: '', updated_at: '',
    ...overrides,
  }
}

function nature(id: number, overrides: Partial<TransactionNature> = {}): TransactionNature {
  return {
    transaction_id: id, effective: true, type: '지출', date: '2026-06-09', merchant: '샘플배달', effective_category_major: '식비', effective_category_minor: '배달',
    payment_form: 'ad_hoc', commitment_kind: null, loan_account_id: null, installment_plan_id: null, commitment: null,
    adjustability: 'adjustable', adjustability_source: 'category_default', inherited_category_commitment: null,
    levels: { fixed: null, transaction: null, commitment: null, category_commitment: null, category_default: 'adjustable' },
    excluded_from_commitments: false, installment_link_unconfirmed: false, necessity_conflict: false,
    membership_mode: 'rule', membership_eligible: true, explicit_commitment_id: null, outside_period: false, matching_rule_commitments: [],
    ...overrides,
  }
}

vi.mock('../../hooks/useTransactions', () => {
  const noop = () => ({ mutateAsync: vi.fn().mockResolvedValue({ updated: 1 }), isPending: false })
  const wrap = <T,>(data: T) => ({ data, isLoading: false, error: null, refetch: vi.fn() })
  return {
    useTransactionList: (params: TransactionListParams) => {
      mocks.listCalls.push(params)
      return { ...wrap({ total: mocks.rows.length, page: 1, per_page: 40, items: mocks.rows, summary: mocks.summary }), error: mocks.listError }
    },
    useTransactionFilterOptions: () => wrap({ category_options: ['식비', '구독'], category_minor_options: ['배달'], category_minor_options_by_major: { 식비: ['배달'] }, payment_method_options: ['카드 A'] }),
    useTransactionDetail: (id: number | null) =>
      wrap(id === 1 ? tx() : id ? tx({ id, date: '2026-01-01', time: '05:52:21', merchant: '연결된 거래', amount: -1200, payment_method: '카드 B', description: '원본', effective_category_major: '구독', effective_category_minor: null, category_minor: null }) : undefined),
    useTransactionTypePreview: () => ({ ...wrap(undefined), isFetching: false }),
    useUpdateTransaction: () => ({ mutateAsync: mocks.update.mockResolvedValue({}), isPending: false }),
    useDeleteTransaction: noop,
    useRestoreTransaction: noop,
    useBulkUpdateTransactions: () => ({ mutateAsync: mocks.bulkUpdate.mockResolvedValue({ updated: 1 }), isPending: false }),
    useBulkDeletePreview: () => ({ mutateAsync: mocks.bulkDeletePreview, isPending: false }),
    useBulkDeleteTransactions: () => ({ mutateAsync: mocks.bulkDelete, isPending: false }),
    useBulkRestorePreview: () => ({
      mutateAsync: mocks.bulkRestorePreview.mockResolvedValue({ count: 1, period_start: '2026-06-09', period_end: '2026-06-09', expense_total: -23000, representative_merchants: ['샘플배달'] }),
      isPending: false,
    }),
    useBulkRestoreTransactions: () => ({ mutateAsync: mocks.bulkRestore.mockResolvedValue({ updated: 1 }), isPending: false }),
  }
})

vi.mock('../../hooks/useNature', () => ({
  useRecurringCommitments: () => ({ data: undefined, isLoading: false, error: null }),
  useSetTransactionMembership: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useTransactionNature: (id: number | null) => ({ data: id ? nature(id) : undefined, isLoading: false, error: null }),
  useTransferPurposeDetail: () => ({ data: undefined, isLoading: false, error: null }),
  useSetTransactionAdjustability: () => ({ mutateAsync: mocks.setAdjustability.mockResolvedValue({}), isPending: false }),
  useSetTransferPurpose: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useBulkSetAdjustability: () => ({ mutateAsync: mocks.bulkAdjustability, isPending: false }),
  useBulkSetTransferPurpose: () => ({ mutateAsync: mocks.bulkPurpose, isPending: false }),
}))

vi.mock('../../hooks/useOneOffEvents', () => ({
  useOneOffEvents: () => ({ data: [{ id: 7, name: '기존 합성 묶음' }], error: null }),
  useOneOffEventActions: () => ({
    create: { mutateAsync: mocks.createEvent, isPending: false },
    editMembers: { mutateAsync: mocks.editMembers, isPending: false },
  }),
}))

vi.mock('../../hooks/useSettings', () => ({
  useAnalyticsSettings: () => ({
    data: { effective: { bulk_operations: { require_preview: true, require_confirmation: true, show_undo_after_delete: true, max_bulk_rows_without_extra_confirmation: 100 } } },
    isLoading: false, error: null, refetch: vi.fn(),
  }),
}))

vi.mock('../../hooks/useWriteAccess', () => ({ useWriteAccess: () => mocks.write }))

function CurrentSearch() {
  return <output data-testid="ledger-url">{useLocation().search}</output>
}

function renderPath() {
  return new URLSearchParams(screen.getByTestId('ledger-url').textContent ?? '')
}

function bulkRejection(transactionId: number, reasonCode: string) {
  return new Error(`422: ${JSON.stringify({
    detail: { code: 'bulk_transaction_edit_rejected', rejections: [{ transaction_id: transactionId, reason_code: reasonCode, detail: 'internal' }] },
  })}`)
}

function Back() {
  const navigate = useNavigate()
  return <button type="button" onClick={() => navigate(-1)}>시험용 뒤로</button>
}

function renderPage(path = '/ledger') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/ledger" element={<TransactionSheetProvider><TransactionsPage /><CurrentSearch /><Back /></TransactionSheetProvider>} />
        <Route path="/cleanup/inbox" element={<div><p>분류 화면</p><Link to="/ledger?adjustability=undecided&type=%EC%A7%80%EC%B6%9C">돌아가기</Link></div>} />
        <Route path="/cleanup/recurring" element={<p>정기 지급 화면</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('TransactionsPage', () => {
  beforeEach(() => {
    for (const mock of [mocks.bulkUpdate, mocks.update, mocks.bulkDeletePreview, mocks.bulkDelete, mocks.bulkRestorePreview, mocks.bulkRestore, mocks.bulkAdjustability, mocks.bulkPurpose, mocks.setAdjustability]) mock.mockReset()
    mocks.bulkAdjustability.mockResolvedValue({ transaction_ids: [1], changed_count: 1 })
    mocks.bulkPurpose.mockResolvedValue({ transaction_ids: [1], changed_count: 1 })
    mocks.bulkDeletePreview.mockResolvedValue({ count: 1, period_start: '2026-06-09', period_end: '2026-06-09', expense_total: 23000, representative_merchants: ['샘플배달'] })
    mocks.bulkDelete.mockResolvedValue({ updated: 1 })
    mocks.listCalls.length = 0
    mocks.rows = [tx()]
    mocks.summary = undefined
    mocks.createEvent.mockReset()
    mocks.editMembers.mockReset()
    mocks.listError = null
    mocks.write = true
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('미분류 마지막 페이지가 비면 같은 조건의 마지막 유효 페이지로 이동한다', async () => {
    mocks.rows = []
    renderPage('/ledger?uncategorized_major=1&page=2')
    await waitFor(() => expect(renderPath().has('page')).toBe(false))
    expect(renderPath().get('uncategorized_major')).toBe('1')
    expect(mocks.listCalls[mocks.listCalls.length - 1]).toMatchObject({ page: 1, uncategorized_major: true })
  })

  it('미분류 체크리스트에서 전체 기간으로 시작하고 검색과 필터 해제 시 다른 조건을 유지한다', () => {
    renderPage('/ledger?uncategorized_major=1')
    expect(mocks.listCalls[mocks.listCalls.length - 1]).toMatchObject({ uncategorized_major: true, start_date: undefined, end_date: undefined })
    expect(screen.getByText('대분류가 없는 지출만')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('거래처·설명·메모 찾기'), { target: { value: '배달' } })
    fireEvent.click(screen.getByRole('button', { name: '적용' }))
    expect(renderPath().get('uncategorized_major')).toBe('1')
    expect(mocks.listCalls[mocks.listCalls.length - 1]).toMatchObject({ uncategorized_major: true, search: '배달' })
    fireEvent.click(screen.getByRole('button', { name: '대분류가 없는 지출 필터 해제' }))
    expect(renderPath().has('uncategorized_major')).toBe(false)
    expect(mocks.listCalls[mocks.listCalls.length - 1]).toMatchObject({ uncategorized_major: undefined, search: '배달' })
    expect(screen.queryByText('대분류가 없는 지출만')).not.toBeInTheDocument()
  })

  it('거래 목록과 새 축(지급 형태·조정 가능성·흐름표 줄) 조회 조건을 보인다 — 예전 반복 입력은 없다', () => {
    renderPage()
    expect(screen.getByRole('heading', { level: 1, name: '거래 원장' })).toBeInTheDocument()
    expect(screen.getByText('샘플배달')).toBeInTheDocument()
    expect(screen.getByText('-23,000원')).toBeInTheDocument()
    expect(screen.getByLabelText('지급 형태')).toBeInTheDocument()
    expect(screen.getByLabelText('조정 가능성')).toBeInTheDocument()
    expect(screen.getByLabelText('월 흐름표 줄')).toBeInTheDocument()
    expect(screen.queryByLabelText('반복분류')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('고정/변동')).not.toBeInTheDocument()
  })

  it('거래처를 누르면 고치기 패널이 열리고 출처와 조정 가능성 근거를 보인다 (예전 고정/변동·반복 입력 없음)', () => {
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: '샘플배달 2026-06-09 거래 고치기' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText(/샘플배달-원본/)).toBeInTheDocument()
    expect(within(dialog).getAllByText(/카테고리 기본값/).length).toBeGreaterThan(0)
    expect(within(dialog).getByRole('radio', { name: /따로 정하지 않음.*조정 가능 \(카테고리 기본값\)/ })).toBeChecked()
    expect(within(dialog).queryByText('반복분류')).not.toBeInTheDocument()
    expect(within(dialog).queryByText('고정/변동')).not.toBeInTheDocument()
  })

  it('거래처·대분류 일괄 수정은 선택 범위와 바뀔 값을 확인한 후 저장한다', async () => {
    renderPage()
    fireEvent.click(screen.getByLabelText('샘플배달 선택'))
    expect(screen.getByText('1건 선택됨')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('일괄 거래처'), { target: { value: '샘플 서비스' } })
    fireEvent.change(screen.getByLabelText('일괄 대분류'), { target: { value: '구독' } })
    fireEvent.click(screen.getByRole('button', { name: '일괄 적용' }))
    const confirmation = within(screen.getByRole('alertdialog'))
    expect(confirmation.getByText(/거래처: 샘플 서비스, 대분류: 구독/)).toBeInTheDocument()
    expect(mocks.bulkUpdate).not.toHaveBeenCalled()
    fireEvent.click(confirmation.getByRole('button', { name: '수정 실행' }))
    await waitFor(() => expect(mocks.bulkUpdate).toHaveBeenCalledWith({ ids: [1], merchant: '샘플 서비스', category_major_user: '구독' }))
    expect(mocks.bulkAdjustability).not.toHaveBeenCalled()
  })

  it('고친 유형 옆에 원본 유형을 함께 보인다', () => {
    mocks.rows = [tx({ type: '지출', type_original: '이체', type_user: '지출' }), tx({ id: 2, merchant: '그대로인 거래' })]
    renderPage()
    const rowOf = (merchant: string) => screen.getByRole('button', { name: new RegExp(`${merchant}.*거래 고치기`) }).closest('tr')
    expect(rowOf('샘플배달')).toHaveTextContent('원본 유형 이체')
    expect(rowOf('그대로인 거래')).not.toHaveTextContent('원본 유형')
  })

  it('선택 전체를 조정 가능성 원자 API에 한 번만 보내고 422에서 행별 사유와 선택을 유지한다', async () => {
    mocks.rows = [tx(), tx({ id: 2, merchant: '합성 수입', type: '수입' })]
    mocks.bulkAdjustability.mockRejectedValueOnce(bulkRejection(2, 'wrong_type'))
    renderPage()
    fireEvent.click(screen.getByLabelText('페이지 전체 선택'))
    fireEvent.change(screen.getByLabelText('일괄 작업'), { target: { value: 'adjustability' } })
    fireEvent.change(screen.getByLabelText('일괄 조정 가능성'), { target: { value: 'protected' } })
    fireEvent.click(screen.getByRole('button', { name: '일괄 적용' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('거래 #2, 합성 수입 — 이 작업에 해당하는 거래 유형이 아님')
    expect(mocks.bulkAdjustability).toHaveBeenCalledTimes(1)
    expect(mocks.bulkAdjustability).toHaveBeenCalledWith({ transaction_ids: [1, 2], adjustability: 'protected' })
    expect(mocks.bulkUpdate).not.toHaveBeenCalled()
    expect(screen.getByRole('checkbox', { name: '샘플배달 선택' })).toBeChecked()
    fireEvent.click(screen.getByLabelText('합성 수입 선택'))
    fireEvent.change(screen.getByLabelText('일괄 조정 가능성'), { target: { value: 'clear' } })
    fireEvent.click(screen.getByRole('button', { name: '일괄 적용' }))
    await waitFor(() => expect(mocks.bulkAdjustability).toHaveBeenLastCalledWith({ transaction_ids: [1], adjustability: null }))
    await waitFor(() => expect(screen.queryByText('1건 선택됨')).not.toBeInTheDocument())
  })

  it('이체 목적도 한 번의 원자 저장으로 보내며, 422는 해당 거래를 명시한다', async () => {
    mocks.rows = [tx({ type: '이체' }), tx({ id: 2, merchant: '합성 외화 이체', type: '이체', currency: 'USD' })]
    mocks.bulkPurpose.mockRejectedValueOnce(bulkRejection(2, 'not_krw'))
    renderPage()
    fireEvent.click(screen.getByLabelText('페이지 전체 선택'))
    fireEvent.change(screen.getByLabelText('일괄 작업'), { target: { value: 'purpose' } })
    fireEvent.change(screen.getByLabelText('일괄 이체 목적'), { target: { value: 'internal_move' } })
    fireEvent.click(screen.getByRole('button', { name: '일괄 적용' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('거래 #2, 합성 외화 이체 — 원화 거래가 아님')
    expect(mocks.bulkPurpose).toHaveBeenCalledTimes(1)
    expect(mocks.bulkPurpose).toHaveBeenCalledWith({ transaction_ids: [1, 2], purpose: 'internal_move' })
    fireEvent.click(screen.getByLabelText('합성 외화 이체 선택'))
    fireEvent.change(screen.getByLabelText('일괄 이체 목적'), { target: { value: 'clear' } })
    fireEvent.click(screen.getByRole('button', { name: '일괄 적용' }))
    await waitFor(() => expect(mocks.bulkPurpose).toHaveBeenLastCalledWith({ transaction_ids: [1], purpose: null }))
  })

  it('이미 삭제된 행은 복원에만 보내며, 미리보기를 취소하거나 확인할 수 있다', async () => {
    mocks.rows = [tx(), tx({ id: 2, merchant: '합성 삭제 거래', is_deleted: true })]
    renderPage('/ledger?include_deleted=1')
    fireEvent.click(screen.getByLabelText('페이지 전체 선택'))
    fireEvent.click(screen.getByRole('button', { name: '복원' }))
    let confirmation = within(await screen.findByRole('alertdialog'))
    expect(mocks.bulkRestorePreview).toHaveBeenCalledWith({ ids: [2] })
    expect(confirmation.getByText(/거래 1건/)).toBeInTheDocument()
    fireEvent.click(confirmation.getByRole('button', { name: '취소' }))
    expect(mocks.bulkRestore).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '복원' }))
    confirmation = within(await screen.findByRole('alertdialog'))
    fireEvent.click(confirmation.getByRole('button', { name: '복원 실행' }))
    await waitFor(() => expect(mocks.bulkRestore).toHaveBeenCalledWith({ ids: [2] }))
  })

  it('삭제 미리보기와 저장에 아직 삭제되지 않은 행만 보낸다', async () => {
    mocks.rows = [tx(), tx({ id: 2, merchant: '합성 삭제 거래', is_deleted: true })]
    renderPage('/ledger?include_deleted=1')
    fireEvent.click(screen.getByLabelText('페이지 전체 선택'))
    fireEvent.click(screen.getByRole('button', { name: '삭제' }))
    const confirmation = within(await screen.findByRole('alertdialog'))
    expect(mocks.bulkDeletePreview).toHaveBeenCalledWith({ ids: [1] })
    expect(mocks.bulkDelete).not.toHaveBeenCalled()
    fireEvent.click(confirmation.getByRole('button', { name: '삭제 실행' }))
    await waitFor(() => expect(mocks.bulkDelete).toHaveBeenCalledWith({ ids: [1] }))
  })

  it('거래 번호 주소는 목록 밖의 거래도 열고, 메모만 고쳐 저장한다', async () => {
    renderPage('/ledger?transaction_id=99')
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/05:52:21/)).toBeInTheDocument()
    expect(within(dialog).getByText('카드 B')).toBeInTheDocument()
    fireEvent.change(within(dialog).getByLabelText('메모'), { target: { value: '확인함' } })
    fireEvent.click(within(dialog).getByRole('button', { name: '저장' }))
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith({ id: 99, data: { memo: '확인함' } }))
    expect(mocks.setAdjustability).not.toHaveBeenCalled()
  })

  it('조정 가능성은 예전 분류 칸이 아니라 거래 단위 값으로 따로 저장한다', async () => {
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: '샘플배달 2026-06-09 거래 고치기' }))
    const dialog = screen.getByRole('dialog')
    fireEvent.click(within(dialog).getByRole('radio', { name: /^보호/ }))
    fireEvent.click(within(dialog).getByRole('button', { name: '저장' }))
    await waitFor(() => expect(mocks.setAdjustability).toHaveBeenCalledWith({ id: 1, value: 'protected' }))
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('조회 조건은 주소에 남아 다른 화면에 다녀와도 그대로다', () => {
    renderPage()
    fireEvent.change(screen.getByLabelText('조정 가능성'), { target: { value: 'undecided' } })
    fireEvent.change(screen.getByLabelText('거래 유형'), { target: { value: '지출' } })
    fireEvent.click(screen.getByRole('button', { name: '적용' }))
    expect(mocks.listCalls[mocks.listCalls.length - 1]).toEqual(expect.objectContaining({ adjustability: 'undecided', type: '지출', page: 1 }))
    // 다른 화면으로 갔다가 같은 주소로 돌아오면 조건이 다시 채워진다
    fireEvent.click(screen.getByRole('link', { name: '지출 분류하기' }))
    expect(screen.getByText('분류 화면')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('link', { name: '돌아가기' }))
    expect(screen.getByLabelText('조정 가능성')).toHaveValue('undecided')
    expect(screen.getByLabelText('거래 유형')).toHaveValue('지출')
    expect(mocks.listCalls[mocks.listCalls.length - 1]).toEqual(expect.objectContaining({ adjustability: 'undecided', type: '지출' }))
  })

  it('접힌 필터는 적용된 조건 수를 표시하고 검색이 기존 주소 조건을 유지한다', () => {
    renderPage('/ledger?type=지출&merchant=&sort=date_desc&include_deleted=0')
    const toggle = screen.getByRole('button', { name: '필터 (적용 2개)' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByLabelText('거래 유형')).toHaveValue('지출')
    fireEvent.click(toggle)
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '합성 거래처' } })
    fireEvent.click(screen.getByRole('button', { name: '거래 검색' }))
    expect(renderPath().get('search')).toBe('합성 거래처')
    expect(renderPath().get('type')).toBe('지출')
    expect(renderPath().get('merchant')).toBe('')
  })

  it.each(['date_desc', 'date_asc', 'abs_amount_desc', 'abs_amount_asc'])('서버 정렬 %s를 주소와 API에 적용한다', (sort) => {
    renderPage('/ledger?page=2')
    const label = { date_desc: '최근순', date_asc: '오래된순', abs_amount_desc: '큰 금액순', abs_amount_asc: '작은 금액순' }[sort]
    fireEvent.click(within(screen.getByRole('tablist', { name: '정렬' })).getByRole('tab', { name: label }))
    expect(mocks.listCalls[mocks.listCalls.length - 1]).toMatchObject({ sort, page: 1 })
    expect(renderPath().get('sort')).toBe(sort)
    expect(renderPath().has('page')).toBe(false)
  })

  it('조건 전체 합계와 하루 합계는 서버 값으로 보이고, 고른 거래의 합은 따로 보인다', () => {
    mocks.rows = [tx(), tx({ id: 2, merchant: '합성 외화', currency: 'USD', amount: -10 }), tx({ id: 3, date: '2026-06-08', merchant: '합성 카페', amount: -4000 })]
    mocks.summary = {
      amount_basis: 'transactions', excluded: ['non_krw_currency'],
      totals: { expense_net: 91000, income: 0, transfer_in: 0, transfer_out: 0, transaction_count: 7, excluded_transaction_count: 1 },
      day_totals: [{ date: '2026-06-09', expense_net: 23000, income: 0, transaction_count: 1 }, { date: '2026-06-08', expense_net: 68000, income: 5000, transaction_count: 6 }],
      category_counts: [{ category_major: '식비', transaction_count: 5 }, { category_major: '', transaction_count: 2 }],
      type_category_counts: [{ type: '지출', category_major: '식비', transaction_count: 5 }, { type: '지출', category_major: '', transaction_count: 2 }],
      type_counts: [{ type: '지출', transaction_count: 7 }],
    }
    renderPage('/ledger?start_date=2026-06-01&end_date=2026-06-30&page=2')
    expect(screen.getByText('2026년 6월 1일 ~ 2026년 6월 30일')).toBeInTheDocument()
    const figures = within(screen.getByLabelText('조건 합계'))
    expect(figures.getByText('91,000원')).toBeInTheDocument()
    expect(figures.getByText('합계에서 뺀 거래')).toBeInTheDocument()
    const day = within(screen.getByRole('row', { name: /2026년 6월 8일 월요일/ }))
    expect(day.getByText('지출 -68,000원')).toBeInTheDocument()
    expect(day.getByText('수입 +5,000원')).toBeInTheDocument()
    expect(day.getByText('하루 6건 중 1건')).toBeInTheDocument()
    fireEvent.click(screen.getByLabelText('페이지 전체 선택'))
    expect(figures.getByText('-27,000원')).toBeInTheDocument()
    expect(figures.getByText('3건 중 원화·미삭제 2건의 합')).toBeInTheDocument()
  })

  it('카테고리 칩은 건수와 함께 바로 좁히고 다른 조건은 남긴다', () => {
    mocks.summary = {
      amount_basis: 'transactions', excluded: [],
      totals: { expense_net: 0, income: 0, transfer_in: 0, transfer_out: 0, transaction_count: 7, excluded_transaction_count: 0 },
      day_totals: [], category_counts: [{ category_major: '식비', transaction_count: 5 }, { category_major: '', transaction_count: 2 }],
      type_category_counts: [{ type: '지출', category_major: '식비', transaction_count: 5 }, { type: '지출', category_major: '', transaction_count: 2 }],
      type_counts: [{ type: '지출', transaction_count: 7 }],
    }
    renderPage('/ledger?type=지출&category_minor=배달&page=3')
    const chips = within(screen.getByRole('group', { name: '카테고리로 좁히기' }))
    expect(chips.getByRole('button', { name: '전체 7' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(chips.getByRole('button', { name: '대분류 없음 2' }))
    expect(renderPath().get('category_major')).toBe('')
    expect(renderPath().get('type')).toBe('지출')
    expect(renderPath().has('category_minor')).toBe(false)
    expect(renderPath().has('page')).toBe(false)
    fireEvent.click(chips.getByRole('button', { name: '전체 7' }))
    expect(renderPath().has('category_major')).toBe(false)
  })

  it('유형을 고르지 않으면 유형별로 묶고, 묶음 안 칩은 유형과 카테고리를 함께 건다', () => {
    mocks.summary = {
      amount_basis: 'transactions', excluded: [],
      totals: { expense_net: 0, income: 0, transfer_in: 0, transfer_out: 0, transaction_count: 10, excluded_transaction_count: 0 },
      day_totals: [], category_counts: [{ category_major: '기타', transaction_count: 6 }],
      type_category_counts: [
        { type: '지출', category_major: '식비', transaction_count: 4 }, { type: '지출', category_major: '기타', transaction_count: 1 },
        { type: '수입', category_major: '기타', transaction_count: 2 }, { type: '이체', category_major: '기타', transaction_count: 3 },
      ],
      type_counts: [{ type: '지출', transaction_count: 5 }, { type: '수입', transaction_count: 2 }, { type: '이체', transaction_count: 3 }],
    }
    renderPage('/ledger?page=2')
    const kinds = within(screen.getByRole('tablist', { name: '유형 고르기' }))
    expect(kinds.getByRole('tab', { name: '모두' })).toHaveAttribute('aria-selected', 'true')
    expect(within(screen.getByRole('group', { name: '지출 카테고리로 좁히기' })).getByRole('button', { name: '기타 1' })).toBeInTheDocument()
    expect(within(screen.getByRole('group', { name: '이체 카테고리로 좁히기' })).getByRole('button', { name: '기타 3' })).toBeInTheDocument()
    fireEvent.click(within(screen.getByRole('group', { name: '수입 카테고리로 좁히기' })).getByRole('button', { name: '기타 2' }))
    expect(renderPath().get('type')).toBe('수입')
    expect(renderPath().get('category_major')).toBe('기타')
    expect(renderPath().has('page')).toBe(false)
    expect(mocks.listCalls[mocks.listCalls.length - 1]).toMatchObject({ type: '수입', category_major: '기타' })

    // 유형을 바꾸면 그 유형에 없을 수 있는 카테고리 조건은 풀린다
    fireEvent.click(kinds.getByRole('tab', { name: '이체' }))
    expect(renderPath().get('type')).toBe('이체')
    expect(renderPath().has('category_major')).toBe(false)
    fireEvent.click(kinds.getByRole('tab', { name: '모두' }))
    expect(renderPath().has('type')).toBe(false)
  })

  it('나뉜 환불은 유형 전체에서 한 번만 세고, 뒤로 가면 앞서 고른 묶음으로 돌아간다', () => {
    mocks.summary = {
      amount_basis: 'matching_flow_lines', excluded: [],
      totals: { expense_net: 0, income: 0, transfer_in: 0, transfer_out: 0, transaction_count: 1, excluded_transaction_count: 0 },
      day_totals: [], category_counts: [],
      type_category_counts: [{ type: '지출', category_major: '식비', transaction_count: 1 }, { type: '지출', category_major: '기타', transaction_count: 1 }],
      type_counts: [{ type: '지출', transaction_count: 1 }],
    }
    renderPage('/ledger?one_off=include')
    fireEvent.click(screen.getByRole('tab', { name: '지출' }))
    const chips = within(screen.getByRole('group', { name: '카테고리로 좁히기' }))
    fireEvent.click(chips.getByRole('button', { name: '식비 1' }))
    fireEvent.click(chips.getByRole('button', { name: '전체 1' }))
    expect(renderPath().has('category_major')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: '시험용 뒤로' }))
    expect(renderPath().get('category_major')).toBe('식비')
    fireEvent.click(screen.getByRole('button', { name: '시험용 뒤로' }))
    expect(renderPath().get('type')).toBe('지출')
    expect(renderPath().has('category_major')).toBe(false)
  })

  it('수입과 지출을 함께 거는 기존 주소도 유형 고르기에 이름으로 보인다', () => {
    renderPage('/ledger?type=income_expense')
    expect(within(screen.getByRole('tablist', { name: '유형 고르기' })).getByRole('tab', { name: '수입·지출' })).toHaveAttribute('aria-selected', 'true')
    expect(mocks.listCalls[mocks.listCalls.length - 1]).toMatchObject({ type: 'income_expense' })
    expect(screen.queryByRole('button', { name: '카테고리 필터 해제' })).not.toBeInTheDocument()
  })

  it('두 유형을 함께 볼 때 걸린 카테고리도 이름으로 보인다', () => {
    renderPage('/ledger?type=income_expense&category_major=기타')
    expect(screen.getByText('수입·지출의 기타')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '카테고리 필터 해제' }))
    expect(renderPath().has('category_major')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: '시험용 뒤로' }))
    expect(renderPath().get('category_major')).toBe('기타')
  })

  it('금액순이면 날짜로 묶지 않고 줄마다 날짜를 적는다', () => {
    renderPage('/ledger?sort=abs_amount_desc')
    expect(screen.queryByRole('rowheader')).not.toBeInTheDocument()
    expect(screen.getByText('2026-06-09')).toBeInTheDocument()
  })

  it('딥링크의 빈 정확 일치 값과 흐름 조건을 누락하지 않고 적용한다', () => {
    renderPage('/ledger?sort=abs_amount_desc&merchant=&category_major=%EB%AF%B8%EB%B6%84%EB%A5%98&category_minor=&commitment_kind=&adjustability_source=category_commitment&one_off=exclude&spend_scope=living')
    expect(mocks.listCalls[mocks.listCalls.length - 1]).toMatchObject({
      sort: 'abs_amount_desc', merchant: '', category_major: '미분류', category_minor: '', commitment_kind: '',
      adjustability_source: 'category_commitment', one_off: 'exclude', spend_scope: 'living',
    })
    expect(screen.getByLabelText('빈 거래처만')).toBeChecked()
    fireEvent.click(screen.getByRole('button', { name: '적용' }))
    expect(renderPath().get('merchant')).toBe('')
    expect(renderPath().get('category_minor')).toBe('')
    fireEvent.click(screen.getByRole('button', { name: '초기화' }))
    expect(renderPath().has('merchant')).toBe(false)
    expect(renderPath().has('category_minor')).toBe(false)
  })

  it('읽기 전용이면 선택할 수 있지만 편집과 일괄 쓰기는 활성화하지 않는다', () => {
    mocks.write = false
    renderPage()
    fireEvent.click(screen.getByLabelText('샘플배달 선택'))
    for (const name of ['일괄 적용', '일회성 묶음에 추가', '삭제', '복원']) {
      expect(screen.getByRole('button', { name })).toBeDisabled()
    }
    expect(screen.getByLabelText('일괄 작업')).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: '샘플배달 2026-06-09 거래 고치기' }))
    const dialog = within(screen.getByRole('dialog'))
    expect(dialog.getByRole('button', { name: '저장' })).toBeDisabled()
    expect(mocks.bulkUpdate).not.toHaveBeenCalled()
  })

  it('목록 401과 빈 결과를 구분한다', () => {
    mocks.listError = new Error('401: unauthorized')
    const { unmount } = renderPage()
    expect(screen.getByRole('alert')).toHaveTextContent('API 키가 없거나 맞지 않아 자료를 읽지 못했습니다.')
    unmount()
    mocks.listError = null
    mocks.rows = []
    renderPage()
    expect(screen.getByText('조건에 맞는 거래가 없습니다.')).toBeInTheDocument()
  })

  it('예전 그룹 보기 주소는 정기 지급 묶음으로 보낸다', () => {
    renderPage('/ledger?view=groups')
    expect(screen.getByText('정기 지급 화면')).toBeInTheDocument()
  })
})


describe('일회성 지출 거래 일괄 동작', () => {
  beforeEach(() => {
    mocks.rows = [tx(), tx({ id: 2, merchant: '합성 수입', type: '수입' })]
    mocks.createEvent.mockReset().mockResolvedValue({ name: '새 합성 묶음' })
    mocks.editMembers.mockReset()
  })

  it('공용 선택을 유지하고 일회성 동작에서 거래별 거절 사유를 표시한다', async () => {
    mocks.editMembers.mockRejectedValue(new Error('422: {"detail":[{"transaction_id":2,"reason":"not_expense"}]}'))
    renderPage()
    const expense = screen.getByRole('checkbox', { name: '샘플배달 선택' })
    const income = screen.getByRole('checkbox', { name: '합성 수입 선택' })
    expect(income).toBeEnabled()
    fireEvent.click(expense)
    fireEvent.click(income)
    expect(screen.getByText('2건 선택됨')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '일회성 묶음에 추가' }))
    const panel = within(screen.getByRole('dialog', { name: '일회성 묶음에 추가' }))
    fireEvent.change(panel.getByLabelText('일회성 묶음'), { target: { value: '7' } })
    fireEvent.click(panel.getByRole('button', { name: '선택 거래 추가' }))
    expect(await panel.findByRole('alert')).toHaveTextContent('합성 수입 지출 아님')
    expect(mocks.editMembers).toHaveBeenCalledWith({ eventId: 7, method: 'POST', transactionIds: [1, 2] })
    fireEvent.click(panel.getByRole('button', { name: '닫기' }))
    expect(income).toBeChecked()
    expect(expense).toBeChecked()
    fireEvent.click(income)
    fireEvent.click(screen.getByRole('button', { name: '일회성 묶음에 추가' }))
    fireEvent.change(screen.getByLabelText('새 묶음 이름'), { target: { value: '새 합성 묶음' } })
    fireEvent.click(screen.getByRole('button', { name: '묶음 만들고 추가' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(mocks.createEvent).toHaveBeenCalledWith({ name: '새 합성 묶음', transaction_ids: [1] })
    expect(expense).not.toBeChecked()
  })

  it('일회성 묶음과 경상 줄 필터를 URL에서 읽는다', () => {
    renderPage('/ledger?one_off_event_id=7&one_off=false')
    expect(mocks.listCalls[mocks.listCalls.length - 1]).toMatchObject({ one_off_event_id: 7, one_off: false })
    expect(screen.getByRole('link', { name: '귀속 묶음 보기' })).toHaveAttribute('href', '/cleanup/one-off?event=7')
  })
})
