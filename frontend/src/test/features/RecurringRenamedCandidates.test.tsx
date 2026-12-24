import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RecurringRenamedCandidates } from '../../features/workbench/RecurringRenamedCandidates'
import type { RecurringRenamedCandidate } from '../../types/nature'

const access = vi.hoisted(() => ({ hasWrite: true }))
vi.mock('../../hooks/useWriteAccess', () => ({ useWriteAccess: () => access.hasWrite }))

const candidate: RecurringRenamedCandidate = {
  candidate_key: 'a'.repeat(64),
  commitment_id: 7,
  commitment_name: '합성 정기 묶음',
  merchant: '합성 새 이름',
  payment_method: '합성 결제수단',
  transaction_ids: [42, 41],
  transactions: [
    { transaction_id: 42, date: '2026-04-15', merchant: '합성 새 이름', amount: -1050 },
    { transaction_id: 41, date: '2026-03-15', merchant: '합성 새 이름', amount: -1000 },
  ],
  review_status: 'pending',
  evidence: {
    reference_payment_method: '합성 결제수단', reference_amount_median: 1000, candidate_amount_median: 1025,
    amount_diff_pct: 2.5, reference_day_of_month: 15, max_day_diff: 0, last_member_date: '2026-02-15',
    observed_count: 2, match_basis: 'similar_name', match_basis_label: '거래처 이름이 이어짐', summary: '거래처 이름이 이어짐 · 결제 금액 중앙값 1,000원 → 1,025원 (+2.5%) · 결제일 차이 최대 0일 · 후보 거래 2건',
  },
}

const base = '/api/v1/nature/recurring-commitments'
const candidatesPath = `${base}/renamed-candidates`
const membersPath = `${base}/7/members`
const reviewPath = `${candidatesPath}/${candidate.candidate_key}/review`

function json(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), { status })
}

function setup({ reject = false, dismissed = false, hasWrite = true } = {}) {
  access.hasWrite = hasWrite
  let status: RecurringRenamedCandidate['review_status'] | 'accepted' = dismissed ? 'dismissed' : 'pending'
  const writes: { method: string | undefined; path: string; body: unknown }[] = []
  const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
    const parsed = new URL(url, 'https://synthetic.test')
    const path = parsed.pathname
    const body: unknown = typeof init.body === 'string' ? JSON.parse(init.body) : null
    if (init.method === 'POST' || init.method === 'PUT') writes.push({ path, method: init.method, body })
    if (path === candidatesPath) {
      const includeDismissed = parsed.searchParams.get('include_dismissed') === 'true'
      return json({
        items: status === 'pending' || (status === 'dismissed' && includeDismissed) ? [{ ...candidate, review_status: status }] : [],
        dismissed_count: Number(status === 'dismissed'),
      })
    }
    if (path === reviewPath) {
      status = (body as { review_status: typeof status }).review_status
      return json({ candidate_key: candidate.candidate_key, commitment_id: 7, review_status: status })
    }
    if (path === membersPath) {
      if (reject) return json({ detail: { code: 'recurring_membership_rejected', rejections: [{ transaction_id: 41, reason: 'one_off_member' }] } }, 422)
      status = 'accepted'
      return new Response(null, { status: 204 })
    }
    return json({ detail: 'unexpected synthetic request' }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const invalidation = vi.spyOn(qc, 'invalidateQueries')
  render(<QueryClientProvider client={qc}><RecurringRenamedCandidates /></QueryClientProvider>)
  return { writes, invalidation }
}

afterEach(() => vi.unstubAllGlobals())

describe('RecurringRenamedCandidates', () => {
  it('shows evidence and adds all transactions via the existing atomic member writer', async () => {
    const { writes, invalidation } = setup()
    expect(await screen.findByRole('button', { name: '묶음에 넣기' })).toBeEnabled()
    expect(screen.getByText('합성 정기 묶음')).toBeVisible()
    expect(screen.getByText('합성 결제수단')).toBeVisible()
    expect(screen.getByText(/^결제 금액 .*원 → .*원/)).toHaveTextContent(`결제일 차이 최대 ${candidate.evidence.max_day_diff}일`)
    expect(screen.getByText('거래처 이름이 이어짐')).toBeVisible()
    fireEvent.click(screen.getByText('후보 거래 2건 보기'))
    expect(screen.getByText('2026년 4월 15일')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: '묶음에 넣기' }))
    await waitFor(() => expect(screen.queryByText('이름이 바뀐 정기 결제 후보')).not.toBeInTheDocument())
    expect(writes).toEqual([{ path: membersPath, method: 'POST', body: { transaction_ids: [42, 41] } }])
    expect(invalidation).toHaveBeenCalledWith({ queryKey: ['nature'] })
  })

  it('dismisses and restores, and updates both counts from the refreshed server result', async () => {
    const { writes, invalidation } = setup()
    fireEvent.click(await screen.findByRole('button', { name: '기각' }))
    const toggle = await screen.findByRole('checkbox', { name: '기각한 후보도 보기' })
    expect(screen.queryByRole('list', { name: '이름이 바뀐 정기 결제 후보 목록' })).not.toBeInTheDocument()
    fireEvent.click(toggle)
    expect(await screen.findByText('기각됨')).toBeVisible()
    expect(screen.queryByRole('button', { name: '묶음에 넣기' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '복원' }))
    expect(await screen.findByRole('button', { name: '묶음에 넣기' })).toBeEnabled()
    expect(screen.getByRole('checkbox', { name: '기각한 후보도 보기' })).toBeChecked()
    expect(writes).toEqual(['dismissed', 'pending'].map((review_status) => ({
      path: reviewPath, method: 'PUT', body: { commitment_id: 7, review_status },
    })))
    expect(invalidation.mock.calls.filter(([filters]) => filters?.queryKey?.[0] === 'nature')).toHaveLength(2)
  })

  it('shows the rejected transaction and leaves the candidate available on atomic failure', async () => {
    const { writes, invalidation } = setup({ reject: true })
    fireEvent.click(await screen.findByRole('button', { name: '묶음에 넣기' }))
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText('아무 거래도 묶음에 넣지 않았습니다.')).toBeVisible()
    expect(within(alert).getByText('2026년 3월 15일 합성 새 이름: 일회성 묶음에 속한 거래')).toBeVisible()
    expect(await screen.findByRole('button', { name: '묶음에 넣기' })).toBeEnabled()
    expect(writes).toHaveLength(1)
    expect(invalidation).not.toHaveBeenCalled()
  })

  it.each([false, true])('disables review actions in read-only mode (dismissed=%s)', async (dismissed) => {
    const { writes } = setup({ hasWrite: false, dismissed })
    if (dismissed) {
      fireEvent.click(await screen.findByRole('checkbox', { name: '기각한 후보도 보기' }))
      expect(await screen.findByRole('button', { name: '복원' })).toBeDisabled()
    } else {
      expect(await screen.findByRole('button', { name: '묶음에 넣기' })).toBeDisabled()
      expect(screen.getByRole('button', { name: '기각' })).toBeDisabled()
    }
    await waitFor(() => expect(writes).toEqual([]))
  })
})
