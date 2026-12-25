import { expectInfoTooltip } from '../expectInfoTooltip'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { metricsApi } from '../../api/metrics'
import { commitmentsFixture, commitmentItem, readDataStatusFixture } from './workbenchFixtures'
import { transactionApi } from '../../api/transactions'
import { InstallmentsPage } from '../../features/data/InstallmentsPage'
import type {
  InstallmentPlansResponse,
  InstallmentTransactionLinkItem,
  InstallmentTransactionMappingListResponse,
  InstallmentTransactionSuggestionItem,
  InstallmentTransactionSuggestionListResponse,
} from '../../types/transaction'

vi.mock('../../hooks/useWriteAccess', () => ({ useWriteAccess: () => true }))

function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  })
}

function buildPlan(id: number, displayName: string) {
  return {
    id,
    display_name: displayName,
    merchant: '애플',
    payment_method: '카드',
    total_installments: 3,
    monthly_amount: 300000,
    first_payment_date: '2026-06-05',
    memo: null,
    status: 'active' as const,
    linked_installment_count: 0,
    created_at: '2026-06-27T09:00:00Z',
    updated_at: '2026-06-27T09:00:00Z',
  }
}

function buildPlansResponse(items = [buildPlan(3, '맥북 3개월')]): InstallmentPlansResponse {
  return { items }
}

function buildSuggestion(
  merchant: string,
  suggestedInstallmentNumber: number,
  options: {
    transactionId: number
    conflictReason?: 'installment_number_already_linked' | 'ambiguous_plan_match' | 'competing_transactions' | 'inactive_installment_link' | null
    isUsable?: boolean
    confidence?: 'high' | 'medium' | 'low'
    installmentPlanId?: number
    installmentPlanDisplayName?: string
    installmentPlanMerchant?: string
    totalInstallments?: number
    reviewStatus?: 'pending' | 'not_this_plan'
  },
): InstallmentTransactionSuggestionItem {
  const planId = options.installmentPlanId ?? 3
  const totalInstallments = options.totalInstallments ?? 3

  return {
    transaction: {
      transaction_id: options.transactionId,
      date: '2026-06-03',
      time: '09:00:00',
      type: '지출',
      effective_category_major: '생활',
      effective_category_minor: null,
      description: `${merchant} 결제`,
      merchant,
      amount: -300000,
      currency: 'KRW',
      payment_method: '카드',
      memo: null,
    },
    installment_plan_id: planId,
    installment_plan_display_name: options.installmentPlanDisplayName ?? `계획 ${planId}`,
    installment_plan_merchant: options.installmentPlanMerchant ?? '애플',
    total_installments: totalInstallments,
    monthly_amount: 300000,
    first_payment_date: '2026-06-05',
    suggested_installment_number: suggestedInstallmentNumber,
    expected_billing_date: '2026-06-05',
    amount_delta: 0,
    billing_day_delta: 0,
    score: options.confidence === 'medium' ? 82 : 98,
    confidence: options.confidence ?? 'high',
    reason_labels: ['same_merchant', 'similar_amount', 'same_amount'],
    conflict_reason: options.conflictReason ?? null,
    is_usable: options.isUsable ?? true,
    review_status: options.reviewStatus ?? 'pending',
  }
}

function buildMappingsResponse(linkedItem: InstallmentTransactionLinkItem | null): InstallmentTransactionMappingListResponse {
  if (linkedItem == null) {
    return {
      total: 0,
      page: 1,
      per_page: 40,
      items: [],
    }
  }

  return {
    total: 1,
    page: 1,
    per_page: 40,
    items: [
      {
        transaction_id: linkedItem.transaction_id,
        date: '2026-06-03',
        time: '09:00:00',
        type: '지출',
        effective_category_major: '생활',
        effective_category_minor: null,
        description: '애플 스토어 결제',
        merchant: '애플 스토어',
        amount: -300000,
        currency: 'KRW',
        payment_method: '카드',
        memo: null,
        link: linkedItem,
      },
    ],
  }
}

function installApiMocks(options?: {
  plans?: InstallmentPlansResponse
  suggestions?: InstallmentTransactionSuggestionItem[]
}) {
  let linkedItem: InstallmentTransactionLinkItem | null = null
  let suggestionItems = options?.suggestions ?? [
    buildSuggestion('애플 스토어', 1, { transactionId: 81 }),
    buildSuggestion('애플 케어', 2, {
      transactionId: 82,
      conflictReason: 'installment_number_already_linked',
      isUsable: false,
      confidence: 'medium',
    }),
  ]
  const plansResponse = options?.plans ?? buildPlansResponse()

  const plansSpy = vi
    .spyOn(transactionApi, 'installmentPlans')
    .mockImplementation(async () => plansResponse)
  const mappingsSpy = vi
    .spyOn(transactionApi, 'installmentTransactionMappings')
    .mockImplementation(async () => buildMappingsResponse(linkedItem))
  const suggestionsSpy = vi
    .spyOn(transactionApi, 'installmentTransactionSuggestions')
    .mockImplementation(async () => ({
      total: suggestionItems.length,
      page: 1,
      per_page: 40,
      items: suggestionItems,
    } satisfies InstallmentTransactionSuggestionListResponse))
  const linkSpy = vi
    .spyOn(transactionApi, 'linkTransactionToInstallment')
    .mockImplementation(async (id, data) => {
      const matchedSuggestion = suggestionItems.find(
        (item) =>
          item.transaction.transaction_id === id &&
          item.installment_plan_id === data.installment_plan_id,
      )
      linkedItem = {
        transaction_id: id,
        installment_plan_id: data.installment_plan_id,
        installment_plan_display_name: matchedSuggestion?.installment_plan_display_name ?? '맥북 3개월',
        installment_number: data.installment_number,
        total_installments: matchedSuggestion?.total_installments ?? 3,
        monthly_amount: matchedSuggestion?.monthly_amount ?? 300000,
        due_date: matchedSuggestion?.expected_billing_date ?? '2026-06-05',
        source: 'manual',
        memo: data.memo ?? null,
        created_at: '2026-06-27T09:10:00Z',
        updated_at: '2026-06-27T09:10:00Z',
      }
      suggestionItems = suggestionItems.filter((item) => item.transaction.transaction_id !== id)
      return linkedItem
    })

  return {  linkSpy, mappingsSpy, plansSpy, suggestionsSpy }
}

function renderPage(queryClient: QueryClient, path = '/cleanup/installments') {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <InstallmentsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('InstallmentsPage', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('renders installment suggestions with the proposed number and does not auto-link', async () => {
    const queryClient = createQueryClient()
    const { linkSpy } = installApiMocks()

    renderPage(queryClient)
    await screen.findByLabelText(/^애플 스토어 .+ 회차$/)

    expect(screen.getByLabelText(/^애플 스토어 .+ 회차$/)).toHaveValue(1)
    expect(screen.getAllByText(/거래처 일치/).length).toBeGreaterThan(0)
    expect(screen.queryByText(/비슷한 금액/)).not.toBeInTheDocument()
    expect(linkSpy).not.toHaveBeenCalled()
  })

  it('정리 딥링크는 저장된 할부 미확인 필터로 조회하고 연결 추천을 호출하지 않는다', async () => {
    const { mappingsSpy, suggestionsSpy } = installApiMocks()
    mappingsSpy.mockResolvedValue({
      total: 41,
      page: 1,
      per_page: 40,
      items: [{ ...buildSuggestion('합성 미확인 지출', 1, { transactionId: 31 }).transaction, link: null }],
    })
    renderPage(createQueryClient(), '/cleanup/installments?tab=links&linked=unlinked&unconfirmed_only=1')
    expect(await screen.findByText('합성 미확인 지출')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: '할부 거래' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText('41건')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '할부 표시만 있음' })).toHaveAttribute('aria-pressed', 'true')
    expect(mappingsSpy).toHaveBeenCalledWith({ page: 1, per_page: 40, linked: 'unlinked', search: undefined, installment_plan_id: undefined, unconfirmed_only: true })
    expect(screen.queryByRole('button', { name: /그대로 연결/ })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '모두' }))
    await waitFor(() => expect(mappingsSpy).toHaveBeenLastCalledWith({ page: 1, per_page: 40, linked: 'all', search: undefined, installment_plan_id: undefined, unconfirmed_only: undefined }))
    expect(screen.getByRole('button', { name: '할부 표시만 있음' })).toHaveAttribute('aria-pressed', 'false')
    expect(suggestionsSpy).not.toHaveBeenCalled()
    fireEvent.mouseDown(screen.getByRole('tab', { name: '진행 중인 할부' }), { button: 0 })
    await waitFor(() => expect(suggestionsSpy).toHaveBeenCalled())
  })

  it('미확인 링크 조회가 401이면 빈 목록과 구분한다', async () => {
    const { mappingsSpy } = installApiMocks()
    mappingsSpy.mockRejectedValue(new Error('401: Unauthorized'))
    renderPage(createQueryClient(), '/cleanup/installments?tab=links&linked=unlinked&unconfirmed_only=1')
    expect(await screen.findByText('API 키가 없거나 맞지 않아 자료를 읽지 못했습니다.')).toBeInTheDocument()
    expect(screen.queryByText('미확인 표시가 남은 할부 거래가 없습니다.')).not.toBeInTheDocument()
  })

  it('marks conflict suggestions clearly and disables linking for unusable rows', async () => {
    const queryClient = createQueryClient()
    installApiMocks()

    renderPage(queryClient)
    await screen.findByRole('button', { name: /^애플 케어 .+ 추천 연결$/ })

    expect(screen.getByText(/이미 다른 거래가 연결된 회차입니다/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^애플 케어 .+ 추천 연결$/ })).toBeDisabled()
  })

  it('links a suggestion with the suggested number and refetches suggestions and list', async () => {
    const queryClient = createQueryClient()
    const invalidateQueries = queryClient.invalidateQueries.bind(queryClient)
    const invalidateSpy = vi
      .spyOn(queryClient, 'invalidateQueries')
      .mockImplementation((...args) => invalidateQueries(...args))
    const { linkSpy, suggestionsSpy } = installApiMocks()

    renderPage(queryClient)
    await screen.findByRole('button', { name: /^애플 스토어 .+ 추천 연결$/ })

    const initialSuggestionCalls = suggestionsSpy.mock.calls.length

    fireEvent.click(screen.getByRole('button', { name: /^애플 스토어 .+ 추천 연결$/ }))

    await waitFor(() => {
      expect(linkSpy).toHaveBeenCalledWith(81, {
        installment_plan_id: 3,
        installment_number: 1,
        memo: null,
      })
    })

    await waitFor(() => {
      expect(suggestionsSpy.mock.calls.length).toBeGreaterThan(initialSuggestionCalls)
    })

    await waitFor(() => {
      expect(screen.queryByLabelText(/^애플 스토어 .+ 회차$/)).not.toBeInTheDocument()
    })

    const invalidatedKeys = invalidateSpy.mock.calls.map(([filters]) => filters?.queryKey)
    expect(invalidatedKeys).toEqual(
      expect.arrayContaining([
        ['transactions'],
        ['canonical-views'],
        ['analytics'],
        ['assets'],
      ]),
    )
  })

  it('keeps duplicate transaction suggestions isolated by installment plan when editing and linking', async () => {
    const queryClient = createQueryClient()
    const { linkSpy } = installApiMocks({
      plans: buildPlansResponse([buildPlan(3, '맥북 3개월'), buildPlan(7, '아이패드 6개월')]),
      suggestions: [
        buildSuggestion('애플 스토어', 1, {
          transactionId: 91,
          installmentPlanId: 3,
          installmentPlanDisplayName: '맥북 3개월',
        }),
        buildSuggestion('애플 스토어', 2, {
          transactionId: 91,
          installmentPlanId: 7,
          installmentPlanDisplayName: '아이패드 6개월',
          totalInstallments: 6,
        }),
      ],
    })

    renderPage(queryClient)
    await screen.findAllByRole('button', { name: /^애플 스토어 .+ 추천 연결$/ })

    const firstRow = screen.getByText('맥북 3개월', { selector: 'p' }).closest('li')
    const secondRow = screen.getByText('아이패드 6개월', { selector: 'p' }).closest('li')

    expect(firstRow).not.toBeNull()
    expect(secondRow).not.toBeNull()

    fireEvent.change(within(firstRow!).getByLabelText(/^애플 스토어 .+ 회차$/), {
      target: { value: '4' },
    })
    fireEvent.change(within(secondRow!).getByLabelText(/^애플 스토어 .+ 회차$/), {
      target: { value: '6' },
    })
    fireEvent.click(within(secondRow!).getByRole('button', { name: /^애플 스토어 .+ 추천 연결$/ }))

    await waitFor(() => {
      expect(linkSpy).toHaveBeenCalledWith(91, {
        installment_plan_id: 7,
        installment_number: 6,
        memo: null,
      })
    })

    expect(linkSpy).not.toHaveBeenCalledWith(91, {
      installment_plan_id: 3,
      installment_number: 6,
      memo: null,
    })
  })
  it('계획을 완료 처리한다', async () => {
    const queryClient = createQueryClient()
    installApiMocks()
    const patchSpy = vi.spyOn(transactionApi, 'patchInstallmentPlan').mockResolvedValue({ ...buildPlan(3, '맥북 3개월'), status: 'completed' })
    renderPage(queryClient)
    fireEvent.click(await screen.findByRole('button', { name: '맥북 3개월 고치기' }))
    const select = screen.getByLabelText('맥북 3개월 진행 상태')
    fireEvent.change(select, { target: { value: 'completed' } })
    fireEvent.click(screen.getByRole('button', { name: '저장' }))
    await waitFor(() => expect(patchSpy).toHaveBeenCalledWith(3, { display_name: '맥북 3개월', memo: null, status: 'completed' }))
    expect(document.body.textContent).not.toContain('원원')
  })

  it.each([
    ['ambiguous_plan_match', /여러 계획과 맞습니다/],
    ['competing_transactions', /같은 회차에 맞는 다른 거래가 있습니다/],
  ] as const)('모호한 추천(%s)은 일괄 연결에서 빼고 사람이 고른 계획에만 연결한다', async (conflictReason, text) => {
    const shared = { transactionId: 99, conflictReason, isUsable: false, confidence: 'low' } as const
    const { linkSpy } = installApiMocks({ suggestions: [
      buildSuggestion('모호한 거래처', 1, { ...shared, installmentPlanId: 3, installmentPlanDisplayName: '가 계획' }),
      buildSuggestion('모호한 거래처', 2, { ...shared, installmentPlanId: 4, installmentPlanDisplayName: '나 계획' }),
    ] })
    renderPage(createQueryClient())
    expect(await screen.findAllByText(text)).toHaveLength(2)
    expect(screen.queryByRole('button', { name: /그대로 연결/ })).not.toBeInTheDocument()
    expect(linkSpy).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '모호한 거래처 나 계획 추천 연결' }))
    await waitFor(() => expect(linkSpy).toHaveBeenCalledTimes(1))
    expect(linkSpy).toHaveBeenCalledWith(99, { installment_plan_id: 4, installment_number: 2, memo: null })
  })

  it('이 할부 아님은 그 거래와 계획만 넘기고 되돌릴 수 있다', async () => {
    const pending = buildSuggestion('애플 스토어', 1, { transactionId: 81, conflictReason: 'installment_number_already_linked', isUsable: false })
    const { linkSpy, suggestionsSpy } = installApiMocks()
    let status: 'pending' | 'not_this_plan' = 'pending'
    suggestionsSpy.mockImplementation(async (params) => {
      const items = status === 'pending' ? [pending]
        : params?.include_dismissed ? [{ ...pending, conflict_reason: null, review_status: status }] : []
      return { total: items.length, page: 1, per_page: 10, items }
    })
    const reviewSpy = vi.spyOn(transactionApi, 'reviewInstallmentPlanExclusion').mockImplementation(async ({ action }) => {
      status = action === 'exclude' ? 'not_this_plan' : 'pending'
      return { updated: 1 }
    })
    renderPage(createQueryClient())
    const exclude = await screen.findByRole('button', { name: '애플 스토어 계획 3 이 할부 아님' })
    expect(screen.getByRole('button', { name: '애플 스토어 계획 3 추천 연결' })).toBeDisabled()
    fireEvent.click(exclude)
    await waitFor(() => expect(reviewSpy).toHaveBeenLastCalledWith({ action: 'exclude', transaction_id: 81, installment_plan_id: 3 }))
    await waitFor(() => expect(screen.queryByRole('button', { name: /이 할부 아님/ })).not.toBeInTheDocument())

    fireEvent.click(screen.getByLabelText('할부 아님도 보기'))
    fireEvent.click(await screen.findByRole('button', { name: '애플 스토어 계획 3 되돌리기' }))
    expect(screen.queryByRole('button', { name: /추천 연결/ })).not.toBeInTheDocument()
    await waitFor(() => expect(reviewSpy).toHaveBeenLastCalledWith({ action: 'restore', transaction_id: 81, installment_plan_id: 3 }))
    expect(await screen.findByRole('button', { name: '애플 스토어 계획 3 이 할부 아님' })).toBeInTheDocument()
    expect(linkSpy).not.toHaveBeenCalled()
  })

  it('삭제·병합 연결은 명시적으로 해제하며 추천 거래는 자동 연결하지 않는다', async () => {
    const queryClient = createQueryClient()
    const { linkSpy } = installApiMocks({ suggestions: [{ ...buildSuggestion('연결 보류 거래처', 1, { transactionId: 99, conflictReason: 'inactive_installment_link', isUsable: false }), conflicting_transaction_id: 80, conflicting_transaction_state: 'deleted' }] })
    const unlinkSpy = vi.spyOn(transactionApi, 'unlinkTransactionFromInstallment').mockResolvedValue(undefined)
    renderPage(queryClient)
    const button = await screen.findByRole('button', { name: '연결 보류 거래처 남은 연결 풀기' })
    expect(screen.getByRole('button', { name: /^연결 보류 거래처 .+ 추천 연결$/ })).toBeDisabled()
    expect(screen.getByText(/삭제된 거래 #80의 연결만 풉니다/)).toBeInTheDocument()
    fireEvent.click(button)
    await waitFor(() => expect(unlinkSpy).toHaveBeenCalledWith(80, { require_inactive: true }))
    expect(linkSpy).not.toHaveBeenCalled()
  })

  it('종료·중단과 시작 전은 예정 없음으로 구분하고 마지막 예정 월의 경고와 실제 결제는 유지한다', async () => {
    installApiMocks({ plans: buildPlansResponse(['완료 계획', '중단 계획', '예정 기간 경과', '미래 계획', '마지막 예정 월', '과거 결제'].map((name, index) => buildPlan(index + 1, name))) })
    const plan = { kind: 'installment', kind_label: '할부', remaining_count: 0 } as const
    vi.spyOn(metricsApi, 'commitments').mockResolvedValue(commitmentsFixture([
      commitmentItem({ ...plan, commitment_key: 'installment:1', source_id: 1, name: '완료 계획', lifecycle: 'ended', lifecycle_detail: 'completed', state: 'not_expected' }),
      commitmentItem({ ...plan, commitment_key: 'installment:2', source_id: 2, name: '중단 계획', lifecycle: 'ended', lifecycle_detail: 'cancelled', state: 'not_expected' }),
      commitmentItem({ ...plan, commitment_key: 'installment:3', source_id: 3, name: '예정 기간 경과', end_date: '2026-06-30', state: 'not_expected' }),
      commitmentItem({ ...plan, commitment_key: 'installment:4', source_id: 4, name: '미래 계획', start_date: '2026-08-01', state: 'not_expected' }),
      commitmentItem({ ...plan, commitment_key: 'installment:5', source_id: 5, name: '마지막 예정 월', end_date: '2026-07-01', state: 'expected_not_observed' }),
      commitmentItem({ ...plan, commitment_key: 'installment:6', source_id: 6, name: '과거 결제', lifecycle: 'ended', lifecycle_detail: 'completed', state: 'observed' }),
    ]))
    vi.spyOn(metricsApi, 'readDataStatus').mockResolvedValue(readDataStatusFixture())

    renderPage(createQueryClient(), '/cleanup/installments?tab=observations&month=2026-07')
    await screen.findByText('시작 전, 예정 없음')
    const rows = within(screen.getByRole('list', { name: '할부 계획' })).getAllByRole('listitem')
    for (const button of screen.getAllByRole('button', { name: /고치기$/ })) fireEvent.click(button)
    expect(rows[0]).toHaveTextContent('종료, 예정 없음')
    expect(rows[1]).toHaveTextContent('중단, 예정 없음')
    expect(rows[2]).toHaveTextContent('종료, 예정 없음')
    expect(rows[2]).toHaveTextContent('마지막 회차 예정일 2026년 6월 30일')
    expect(rows[3]).toHaveTextContent('시작 전, 예정 없음')
    for (const row of rows.slice(0, 4)) expect(row).not.toHaveTextContent(/한 달 금액|남은 회차|연결된 결제|있어야 하는데/)
    expect(rows[4]).toHaveTextContent('주기상 있어야 하는데 기록 없음')
    expect(rows[5]).toHaveTextContent('종료, 기록 있음')
    expect(rows[5]).toHaveTextContent('2026년 7월에 연결된 결제 450,000원')
  })
})

it('할부 계획마다 회차 칸과 고른 달의 기록을 읽고 미래 예측은 표시하지 않는다', async () => {
  installApiMocks({ plans: buildPlansResponse([buildPlan(3, '샘플 할부')]) })
  const base = commitmentsFixture()
  const read = vi.spyOn(metricsApi, 'commitments').mockResolvedValue(base)
  vi.spyOn(metricsApi, 'readDataStatus').mockResolvedValue(readDataStatusFixture())
  renderPage(createQueryClient())
  expect(await screen.findByRole('img', { name: '샘플 할부 6회 중 5회 지남, 3·5회차 연결된 거래 없음' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: '샘플 할부 고치기' }))
  expect(screen.getByText(/^한 달 금액 120,000원.*남은 회차 1회$/)).toBeInTheDocument()
  expect(screen.getByText('첫 결제일 2026년 3월 15일, 마지막 회차 예정일 2026년 8월 15일')).toBeInTheDocument()
  expectInfoTooltip(screen.getByRole('button', { name: '할부 계획 설명' }), '앞으로의 출금 예측이나 미납 판정이 아닙니다')
  fireEvent.change(screen.getByRole('combobox', { name: '할부 기록을 볼 달' }), { target: { value: '2026-08' } })
  await waitFor(() => expect(read).toHaveBeenLastCalledWith('2026-08'))
  expect(screen.queryByText('미래 예정')).not.toBeInTheDocument()
})

it('거래를 거르는 조건만 있는 주소는 할부 거래 목록을 열고, 줄에서 계획과 회차를 정해 연결한다', async () => {
  const { linkSpy, mappingsSpy } = installApiMocks()
  mappingsSpy.mockResolvedValue({ total: 1, page: 1, per_page: 40, items: [{ ...buildSuggestion('합성 거래', 1, { transactionId: 31 }).transaction, link: null }] })
  renderPage(createQueryClient(), '/cleanup/installments?linked=unlinked')
  fireEvent.click(await screen.findByRole('button', { name: '합성 거래 연결하기' }))
  expect(screen.getByRole('button', { name: '저장' })).toBeDisabled()
  await screen.findAllByRole('option', { name: '맥북 3개월' })
  fireEvent.change(screen.getByLabelText('할부 계획'), { target: { value: '3' } })
  fireEvent.change(screen.getByLabelText('회차'), { target: { value: '2' } })
  fireEvent.click(screen.getByRole('button', { name: '저장' }))
  await waitFor(() => expect(linkSpy).toHaveBeenCalledWith(31, { installment_plan_id: 3, installment_number: 2, memo: null }))
})
