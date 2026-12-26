import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TransactionEditor } from '../../features/transactions/TransactionEditor'
import { RecurringCommitmentsEditor } from '../../features/workbench/RecurringCommitmentsEditor'
import type { RecurringCommitment, RecurringCommitmentMembers, TransactionNature } from '../../types/nature'
import type { TransactionResponse } from '../../types/transaction'

vi.mock('../../hooks/useWriteAccess', () => ({ useWriteAccess: () => true }))

const bundle: RecurringCommitment = {
  id: 7, label: '합성 정기 묶음', match_scope: 'merchant', merchant_match: 'exact', merchant: '합성 이름',
  category_major: '합성 분류', category_minor: null, cycle: 'monthly', total_count: null, amount_kind: null,
  adjustability: null, start_date: '2026-02-01', end_date: null, origin: 'user', memo: null,
  attributes_confirmed_at: null, needs_attribute_confirmation: false, observed_transaction_count: 2,
  first_observed_date: '2026-01-30', last_observed_date: '2026-02-10', low_observation: false,
  member_transaction_count: 2, first_member_date: '2026-01-30', last_member_date: '2026-02-10',
  created_at: '', updated_at: '',
}

function tx(id: number, merchant: string, date = '2026-02-10'): TransactionResponse {
  return {
    id, merchant, date, time: '12:00:00', type: '지출', type_original: '지출', type_user: null, description: '합성 원본',
    effective_category_major: '합성 분류', effective_category_minor: null, category_major: '합성 분류',
    category_minor: null, category_major_user: null, category_minor_user: null, amount: -1200, currency: 'KRW',
    payment_method: '합성 카드', memo: null, is_deleted: false, merged_into_id: null, is_edited: false,
    source: 'import', created_at: '', updated_at: '',
  }
}

const direct = tx(21, '합성 직접 거래', '2026-01-30')
const rule = tx(22, '합성 이름')
const excluded = tx(23, '합성 제외 거래')
const choices = [tx(24, '합성 검색 하나'), tx(25, '합성 검색 둘')]
const member = (item: TransactionResponse) => ({ ...item, transaction_id: item.id })
const members: RecurringCommitmentMembers = {
  commitment_id: 7, member_transaction_count: 2, excluded_count: 1, overlap_count: 2,
  members: [
    { ...member(direct), commitment_match: 'explicit', outside_period: true, membership_eligible: true, adjustability: 'protected', adjustability_source: 'category_commitment' },
    { ...member(rule), commitment_match: 'rule', outside_period: false, membership_eligible: true, adjustability: 'adjustable', adjustability_source: 'transaction' },
  ],
  excluded: [member(excluded)],
  overlaps: [
    { ...member(rule), rule_winner_id: 7, rule_winner_label: bundle.label!, resolved_commitment_id: 7 },
    { ...member(excluded), rule_winner_id: 8, rule_winner_label: '합성 우선 묶음', resolved_commitment_id: null },
  ],
}
const nature: TransactionNature = {
  ...member(direct), effective: true, payment_form: 'committed', commitment_kind: 'recurring',
  loan_account_id: null, installment_plan_id: null, commitment: { ...bundle, match: 'explicit' },
  adjustability: 'undecided', adjustability_source: 'none',
  inherited_category_commitment: null,
  levels: { fixed: null, transaction: null, commitment: null, category_commitment: null, category_default: null },
  excluded_from_commitments: false, membership_mode: 'explicit', membership_eligible: true,
  explicit_commitment_id: 7, outside_period: true, matching_rule_commitments: [],
  installment_link_unconfirmed: false, necessity_conflict: false,
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status })
}

function setup(overrides: Partial<TransactionNature> = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const requests: { path: string; body: unknown }[] = []
  let membersReads = 0
  const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
    const parsed = new URL(url, 'http://synthetic.test')
    const path = parsed.pathname.replace(/^\/api\/v1/, '')
    if (typeof init.body === 'string') requests.push({ path, body: JSON.parse(init.body) as unknown })
    if (path === '/nature/recurring-commitments') return json({ items: [bundle], pending_confirmation_count: 0, merge_suggestions: [] })
    if (path === '/nature/recurring-commitments/renamed-candidates') return json({ items: [], dismissed_count: 0 })
    if (path === '/nature/recurring-commitments/7/members') {
      if (init.method === 'POST') return json({ detail: { code: 'recurring_membership_rejected', rejections: [{ transaction_id: 25, reason: 'loan_linked' }] } }, 422)
      membersReads++
      return json(members)
    }
    if (path === '/nature/recurring-commitments/7/members/remove' || path === '/nature/recurring-commitments/7/members/restore') return new Response(null, { status: 204 })
    if (path === '/transactions' && parsed.searchParams.get('search') === '합성 검색' && parsed.searchParams.get('type') === '지출') return json({ items: choices, total: 2, page: 1, per_page: 20 })
    if (path === '/transactions/21') return json(direct)
    if (path === '/transactions/filter-options') return json({ category_options: [], category_minor_options_by_major: {} })
    if (path === '/nature/transactions/21' || path === '/nature/transactions/21/commitment') return json({ ...nature, ...overrides })
    return json({ detail: 'unexpected synthetic request' }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  return {
    requests,
    membersReads: () => membersReads,
    render: (component: React.ReactNode) => render(<QueryClientProvider client={queryClient}><MemoryRouter>{component}</MemoryRouter></QueryClientProvider>),
  }
}

afterEach(() => vi.unstubAllGlobals())

describe('RecurringCommitmentsEditor monthly record', () => {
  it.each([['pending', false], ['failed', true]] as const)('does not report absence while the monthly record is %s', async (_, failed) => {
    const app = setup()
    const base = fetch
    vi.stubGlobal('fetch', vi.fn((url: string, init: RequestInit) => {
      if (url.includes('/metrics/data-status')) return Promise.resolve(json({ in_progress_period: '2026-03', closed_periods: ['2026-02'], as_of: { last_closed_period: '2026-02', transaction_as_of: '2026-03-01' } }))
      if (url.includes('/spend-cube')) return failed ? Promise.resolve(json({ detail: 'x' }, 500)) : new Promise<Response>(() => undefined)
      return base(url, init)
    }))
    app.render(<RecurringCommitmentsEditor today="2026-03-01" />)
    expect(await screen.findByRole('list', { name: '정기 지급 묶음' })).toBeInTheDocument()
    if (failed) expect(await screen.findByText('달별 기록을 읽지 못했습니다')).toBeInTheDocument()
    else expect(screen.queryByText('달별 기록을 읽지 못했습니다')).not.toBeInTheDocument()
    expect(screen.queryByText(/12개월간 없음|가져온 거래 없음/)).not.toBeInTheDocument()
  })
})

describe('RecurringCommitmentsEditor membership', () => {
  it('shows the canonical members, overlap winners and excluded list, and reloads after remove and restore', async () => {
    const app = setup()
    app.render(<RecurringCommitmentsEditor today="2026-03-01" />)
    expect(app.membersReads()).toBe(0)
    fireEvent.click(await screen.findByRole('button', { name: /합성 정기 묶음.*자세히$/ }))
    fireEvent.click(screen.getByRole('button', { name: '소속 거래 2건' }))
    const list = await screen.findByRole('list', { name: '소속 거래' })
    expect(within(list).getByText('직접 넣음')).toBeInTheDocument()
    expect(within(list).getByText('기간 밖')).toBeInTheDocument()
    expect(within(list).getByText('이름 규칙')).toBeInTheDocument()
    expect(within(list).getByText(/^보호.*카테고리 묶음에서 상속$/)).toBeInTheDocument()
    expect(within(list).getByText('2026-01-30')).toBeInTheDocument()
    expect(screen.getByText('! 겹침 2건')).toBeInTheDocument()
    fireEvent.click(screen.getByText('겹침 2건 자세히'))
    expect(screen.getByText('이 묶음의 규칙이 먼저')).toBeVisible()
    expect(screen.getByText('먼저인 규칙: 합성 우선 묶음')).toBeVisible()
    fireEvent.click(within(list).getAllByRole('button', { name: '묶음에서 빼기' })[0])
    await waitFor(() => expect(app.membersReads()).toBeGreaterThanOrEqual(2))
    const restore = within(screen.getByRole('list', { name: '제외된 거래' })).getByRole('button', { name: '규칙대로 복원' })
    await waitFor(() => expect(restore).toBeEnabled())
    fireEvent.click(restore)
    await waitFor(() => expect(app.membersReads()).toBeGreaterThanOrEqual(3))
    expect(app.requests).toEqual([
      { path: '/nature/recurring-commitments/7/members/remove', body: { transaction_ids: [21] } },
      { path: '/nature/recurring-commitments/7/members/restore', body: { transaction_ids: [23] } },
    ])
  })

  it('searches expenses, submits one multi-selection request and identifies an atomic rejection', async () => {
    const app = setup()
    app.render(<RecurringCommitmentsEditor today="2026-03-01" />)
    fireEvent.click(await screen.findByRole('button', { name: /합성 정기 묶음.*자세히$/ }))
    fireEvent.click(screen.getByRole('button', { name: '소속 거래 2건' }))
    fireEvent.click(await screen.findByRole('button', { name: '거래 검색해 넣기' }))
    fireEvent.change(screen.getByLabelText('지출 거래 검색'), { target: { value: '합성 검색' } })
    fireEvent.click(screen.getByRole('button', { name: /^검색$/ }))
    fireEvent.click(await screen.findByRole('checkbox', { name: /합성 검색 하나/ }))
    fireEvent.click(screen.getByRole('checkbox', { name: /합성 검색 둘/ }))
    fireEvent.click(screen.getByRole('button', { name: '2건 직접 넣기' }))
    const error = await screen.findByRole('alert')
    expect(error).toHaveTextContent('소속을 바꾸지 않았습니다')
    expect(error).toHaveTextContent('합성 검색 둘 — 대출에 연결된 거래')
    expect(app.requests).toEqual([{ path: '/nature/recurring-commitments/7/members', body: { transaction_ids: [24, 25] } }])
    expect(screen.getByRole('checkbox', { name: /합성 검색 하나/ })).toBeChecked()
  })
})

describe('TransactionEditor recurring membership', () => {
  it('shows the inherited value and donor separately from the actual merchant membership', async () => {
    const app = setup({
      adjustability: 'protected',
      adjustability_source: 'category_commitment',
      inherited_category_commitment: {
        ...bundle, id: 9, label: '합성 카테고리 묶음', match_scope: 'category', merchant: null, match: 'rule',
      },
      levels: { ...nature.levels, category_commitment: 'protected', category_default: 'adjustable' },
    })
    app.render(<TransactionEditor transactionId={21} onClose={vi.fn()} />)
    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByText(/현재 소속.*합성 정기 묶음/)).toBeInTheDocument()
    expect(within(dialog).getByText(/지금 값/)).toHaveTextContent('보호 (카테고리 묶음에서 상속)')
    expect(within(dialog).getByText(/적용되는 값/)).toHaveTextContent('보호 (카테고리 묶음에서 상속, 합성 카테고리 묶음)')
  })

  it.each(['rule', 'excluded'] as const)('shows the current outside-period member and saves %s', async (mode) => {
    const app = setup()
    const close = vi.fn()
    app.render(<TransactionEditor transactionId={21} onClose={close} />)
    const dialog = await screen.findByRole('dialog')
    const selector = await within(dialog).findByLabelText('소속 방식')
    expect(selector).toHaveValue('explicit')
    expect(within(dialog).getByText(/현재 소속.*합성 정기 묶음/)).toBeInTheDocument()
    expect(within(dialog).getByText('기간 밖')).toBeInTheDocument()
    fireEvent.change(selector, { target: { value: mode } })
    fireEvent.click(within(dialog).getByRole('button', { name: '저장' }))
    await waitFor(() => expect(close).toHaveBeenCalledOnce())
    expect(app.requests).toEqual([{ path: '/nature/transactions/21/commitment', body: { mode } }])
  })

  it('requires a bundle before saving an explicit assignment and hides controls for ineligible expenses', async () => {
    const app = setup({ membership_mode: 'rule', explicit_commitment_id: null, commitment: null, outside_period: false })
    const close = vi.fn()
    const view = app.render(<TransactionEditor transactionId={21} onClose={close} />)
    fireEvent.change(await screen.findByLabelText('소속 방식'), { target: { value: 'explicit' } })
    const save = screen.getByRole('button', { name: '저장' })
    expect(save).toBeDisabled()
    await screen.findByRole('option', { name: /합성 정기 묶음/ })
    fireEvent.change(screen.getByLabelText('직접 넣을 정기 지급 묶음'), { target: { value: '7' } })
    fireEvent.click(save)
    await waitFor(() => expect(close).toHaveBeenCalledOnce())
    expect(app.requests).toEqual([{ path: '/nature/transactions/21/commitment', body: { mode: 'explicit', commitment_id: 7 } }])
    view.unmount()
    setup({ membership_eligible: false }).render(<TransactionEditor transactionId={21} onClose={vi.fn()} />)
    await screen.findByText(/지금 값/)
    expect(screen.queryByLabelText('소속 방식')).not.toBeInTheDocument()
  })
})
