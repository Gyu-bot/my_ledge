import { useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TransactionRows } from '../../features/transactions/TransactionRows'
import { TransactionSheetProvider } from '../../features/transactions/TransactionSheetHost'
import { useTransactionList } from '../../hooks/useTransactions'
import { Toaster } from '../../components/ui/sonner'
import type { TransactionResponse } from '../../types/transaction'

vi.mock('../../hooks/useWriteAccess', () => ({ useWriteAccess: () => true }))

const tx: TransactionResponse = {
  id: 1, merchant: '합성 거래', date: '2026-07-18', time: '12:00:00', type: '지출', type_original: '지출', type_user: null, description: '합성 원본',
  effective_category_major: '식비', effective_category_minor: null, category_major: '식비',
  category_minor: null, category_major_user: null, category_minor_user: null, amount: -1200, currency: 'KRW',
  payment_method: '합성 카드', memo: null, is_deleted: false, merged_into_id: null, is_edited: false,
  source: 'import', created_at: '', updated_at: '',
}

function Fixture() {
  useTransactionList({ adjustability: 'undecided' })
  const [visible, setVisible] = useState(true)
  return <>
    <button type="button" data-testid="remove-trigger" onClick={() => setVisible(false)}>모든 행 숨기기</button>
    <main tabIndex={-1} data-transaction-focus-fallback="">
      {visible && <TransactionRows rows={[{ id: 1, title: tx.merchant, date: tx.date, amount: tx.amount, sub: '식비' }]} caption="합성 거래 목록" />}
    </main>
  </>
}

function setup(fail = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const invalidated = vi.spyOn(client, 'invalidateQueries')
  let refreshing = false
  let finishRefetch: () => void = () => {}
  const oldRefetch = new Promise<void>((resolve) => { finishRefetch = resolve })
  vi.stubGlobal('fetch', vi.fn(async (input: string, init: RequestInit) => {
    const path = new URL(input, 'http://fixtures.test').pathname.replace(/^\/api\/v1/, '')
    if (path === '/transactions/1' && init.method === 'PATCH') {
      if (fail) return new Response('{}', { status: 422 })
      refreshing = true
      return new Response(null, { status: 204 })
    }
    if (path === '/transactions' && refreshing) await oldRefetch
    const data = path === '/transactions/1' ? tx : path === '/transactions/filter-options' ? { category_options: ['식비'] }
      : path === '/nature/transactions/1' ? { levels: { fixed: null }, effective: true, membership_eligible: false }
      : { items: [], total: 0, page: 1, per_page: 50 }
    return new Response(JSON.stringify(data))
  }))
  render(<QueryClientProvider client={client}><MemoryRouter><TransactionSheetProvider><Fixture /><Toaster /></TransactionSheetProvider></MemoryRouter></QueryClientProvider>)
  return { invalidated, finishRefetch }
}

async function open() {
  const trigger = screen.getByRole('button', { name: /합성 거래.*거래 고치기/ })
  trigger.focus()
  fireEvent.click(trigger)
  const dialog = await screen.findByRole('dialog', { name: tx.merchant })
  return { trigger, dialog }
}

afterEach(() => vi.unstubAllGlobals())

describe('T074 transaction sheet host', () => {
  it('opens one sheet, consumes Escape, and returns focus to the opener', async () => {
    setup()
    const { trigger, dialog } = await open()
    const otherEscape = vi.fn()
    window.addEventListener('keydown', otherEscape)
    try {
      expect(screen.getAllByRole('dialog')).toHaveLength(1)
      fireEvent.keyDown(dialog, { key: 'Escape' })
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      await waitFor(() => expect(trigger).toHaveFocus())
      expect(otherEscape).not.toHaveBeenCalled()
    } finally {
      window.removeEventListener('keydown', otherEscape)
    }
  })

  it('keeps the sheet mounted when the triggering row disappears and closes before refetch resolves', async () => {
    const { invalidated, finishRefetch } = setup()
    const { dialog } = await open()
    const memo = within(dialog).getByRole('textbox', { name: '메모' })
    fireEvent.change(memo, { target: { value: '합성 수정' } })
    fireEvent.click(screen.getByTestId('remove-trigger'))
    expect(dialog).toBeInTheDocument()
    expect(memo).toHaveValue('합성 수정')
    fireEvent.click(within(dialog).getByRole('button', { name: '저장' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(invalidated).toHaveBeenCalledWith({ queryKey: ['transactions'] })
    expect(await screen.findByText('거래를 고쳤습니다')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('main')).toHaveFocus())
    await act(async () => finishRefetch())
  })

  it('keeps user input after a failed save and displays an error toast', async () => {
    setup(true)
    const { dialog } = await open()
    const memo = within(dialog).getByRole('textbox', { name: '메모' })
    fireEvent.change(memo, { target: { value: '남겨둘 입력' } })
    fireEvent.click(within(dialog).getByRole('button', { name: '저장' }))
    expect(await screen.findByText('저장하지 못했습니다')).toBeInTheDocument()
    expect(dialog).toBeInTheDocument()
    expect(memo).toHaveValue('남겨둘 입력')
  })
})
