import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TransactionEditor } from '../../features/transactions/TransactionEditor'
import type { TransactionResponse, TransactionTypeEffect, TransactionTypePreview } from '../../types/transaction'
import { txFixture } from './workbenchFixtures'

const access = vi.hoisted(() => ({ write: true }))
vi.mock('../../hooks/useWriteAccess', () => ({ useWriteAccess: () => access.write }))

type Call = { method: string; path: string; body: unknown }

const effect = (values: Partial<TransactionTypeEffect> & Pick<TransactionTypeEffect, 'kind' | 'label'>): TransactionTypeEffect => ({
  origin: 'stored', installment_number: null, amount: null, related_transaction_id: null, ...values,
})

function setup(tx: TransactionResponse, { preview = {}, failPreviews = 0 }: { preview?: Partial<TransactionTypePreview>; failPreviews?: number } = {}) {
  const calls: Call[] = []
  let failures = failPreviews
  vi.stubGlobal('fetch', vi.fn(async (input: string, init: RequestInit = {}) => {
    const url = new URL(input, 'http://fixtures.test')
    const path = url.pathname.replace(/^\/api\/v1/, '') + url.search
    const method = init.method ?? 'GET'
    calls.push({ method, path, body: typeof init.body === 'string' ? JSON.parse(init.body) : null })
    const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status })
    if (path.startsWith('/transactions/1/type-preview')) {
      if (failures > 0) { failures -= 1; return json({}, 500) }
      const next = url.searchParams.get('type_user') ?? tx.type_original
      return json({
        transaction_id: 1, amount: tx.amount, type_original: tx.type_original, type_current: tx.type, type_next: next,
        changes_type: next !== tx.type, in_analysis: true, sign_notice: null, stops: [], starts: [], ...preview,
      } satisfies TransactionTypePreview)
    }
    if (path === '/transactions/1') return json(tx)
    if (path === '/transactions/filter-options') return json({ category_options: ['샘플 생활'] })
    if (path === '/nature/transactions/1') return json({ levels: { fixed: null, transaction: null }, effective: true, membership_eligible: false, adjustability: 'undecided', payment_form: 'ad_hoc' })
    if (path.startsWith('/transfer-purposes/')) return json({ purpose: 'savings', purpose_source: 'transaction' })
    return json([])
  }))
  const onClose = vi.fn()
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><TransactionEditor transactionId={1} onClose={onClose} /></MemoryRouter>
    </QueryClientProvider>,
  )
  return { calls, onClose, writes: () => calls.filter((call) => call.method !== 'GET') }
}

const typeSelect = () => screen.findByRole<HTMLSelectElement>('combobox', { name: '유형' })
const saveButton = () => screen.getByRole('button', { name: '저장' })

beforeEach(() => { access.write = true })
afterEach(() => vi.unstubAllGlobals())

describe('T101 거래 유형 고치기', () => {
  it('풀리는 연결을 보인 뒤에만 유형과 다른 값을 한 번에 저장한다', async () => {
    const { calls, writes, onClose } = setup(txFixture(1, { amount: -8000 }), {
      preview: {
        stops: [
          effect({ kind: 'installment', label: '샘플 할부', installment_number: 3 }),
          effect({ kind: 'recurring', origin: 'rule', label: '샘플 구독' }),
          effect({ kind: 'adjustability', label: 'protected' }),
          effect({ kind: 'refund', label: '샘플 환불', amount: 3000, related_transaction_id: 9 }),
        ],
        starts: [effect({ kind: 'transfer_purpose', origin: 'rule', label: 'loan_principal' })],
      },
    })
    const select = await typeSelect()
    expect(await screen.findByText(/조정 가능성 — 지금/)).toBeInTheDocument()
    expect(calls.some((call) => call.path.includes('type-preview'))).toBe(false)

    fireEvent.change(select, { target: { value: '이체' } })
    fireEvent.change(screen.getByRole('textbox', { name: '메모' }), { target: { value: '합성 메모' } })
    expect(saveButton()).toBeDisabled()

    const region = await screen.findByRole('region', { name: '유형을 바꾸면' })
    expect((await within(region).findByRole('list', { name: '풀리는 연결' })).textContent).toBe(
      '할부 연결: 샘플 할부 3회차정기 지급: 샘플 구독 (규칙)조정 가능성: 보호환불 짝: 샘플 환불 3,000원',
    )
    expect(within(region).getByRole('list', { name: '새로 적용되는 연결' })).toHaveTextContent('이체 목적: 대출 원금 상환 (규칙)')
    expect(within(region).getByText(/연결 기록은 지우지 않습니다/)).toBeInTheDocument()
    expect(screen.queryByText(/조정 가능성 — 지금/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '일회성 묶기' })).not.toBeInTheDocument()

    await waitFor(() => expect(saveButton()).toBeEnabled())
    fireEvent.click(saveButton())
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(writes()).toEqual([{ method: 'PATCH', path: '/transactions/1', body: { type_user: '이체', memo: '합성 메모' } }])
  })

  it('유형을 바꾸면 먼저 고르던 이체 목적은 보내지 않는다', async () => {
    const { writes, onClose } = setup(txFixture(1, { type: '이체', amount: -8000 }))
    const purpose = await screen.findByRole<HTMLSelectElement>('combobox', { name: '이체 목적' })
    await waitFor(() => expect(purpose).toHaveValue('savings'))
    fireEvent.change(purpose, { target: { value: 'investment' } })
    fireEvent.change(await typeSelect(), { target: { value: '지출' } })
    expect(screen.queryByRole('combobox', { name: '이체 목적' })).not.toBeInTheDocument()
    await waitFor(() => expect(saveButton()).toBeEnabled())
    fireEvent.click(saveButton())
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(writes().map((call) => call.body)).toEqual([{ type_user: '지출' }])
  })

  it('원본 유형을 함께 보이고 되돌리면 null을 보낸다', async () => {
    const { calls, writes, onClose } = setup(txFixture(1, { type: '지출', type_original: '이체', type_user: '지출' }))
    expect(await typeSelect()).toHaveValue('지출')
    expect(screen.getByText('원본 유형: 이체')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '원본 유형으로 되돌리기' }))
    expect(await typeSelect()).toHaveValue('이체')
    expect(await screen.findByText('유형 지출 → 이체')).toBeInTheDocument()
    expect(calls.find((call) => call.path.includes('type-preview'))?.path).toBe('/transactions/1/type-preview')
    await waitFor(() => expect(saveButton()).toBeEnabled())
    fireEvent.click(saveButton())
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(writes().map((call) => call.body)).toEqual([{ type_user: null }])
  })

  it.each([
    ['expense_refund', '지출', '이체', 5000, /환불로 보고 그만큼 지출에서 뺍니다/],
    ['income_negative', '수입', '지출', -5000, /그만큼 수입 합계가 줄어듭니다/],
  ] as const)('유형과 부호가 어긋나면 저장 전에 알린다: %s', async (notice, next, current, amount, message) => {
    setup(txFixture(1, { type: current, amount }), { preview: { sign_notice: notice } })
    fireEvent.change(await typeSelect(), { target: { value: next } })
    expect(await screen.findByText(message)).toBeInTheDocument()
    await waitFor(() => expect(saveButton()).toBeEnabled())
  })

  it('미리보기를 못 읽으면 저장을 막고 다시 읽을 수 있다', async () => {
    const { writes } = setup(txFixture(1), { failPreviews: 1 })
    fireEvent.change(await typeSelect(), { target: { value: '수입' } })
    const retry = await screen.findByRole('button', { name: '다시 시도' })
    expect(saveButton()).toBeDisabled()
    fireEvent.submit(screen.getByRole('form', { name: '거래 고치기' }))
    expect(writes()).toEqual([])
    fireEvent.click(retry)
    expect(await screen.findByText('풀리거나 새로 적용되는 연결이 없습니다.')).toBeInTheDocument()
    await waitFor(() => expect(saveButton()).toBeEnabled())
  })

  it('쓰기 권한이 없으면 유형도 고칠 수 없다', async () => {
    access.write = false
    setup(txFixture(1, { type_original: '이체', type_user: '지출' }))
    expect(await typeSelect()).toBeDisabled()
    expect(screen.getByRole('button', { name: '원본 유형으로 되돌리기' })).toBeDisabled()
  })
})
