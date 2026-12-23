import { useState, type ReactNode } from 'react'
import { Badge } from '../../ds/Badge'
import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { Input } from '../../components/ui/input'
import { Field } from '../../ds/Field'
import { formatSignedWon } from '../../ds/format'
import { ListSkeleton } from '../../ds/Skeleton'
import { EmptyState, ErrorState } from '../../ds/States'
import { useEditCommitmentMembers, useRecurringCommitmentMembers } from '../../hooks/useNature'
import { useTransactionList } from '../../hooks/useTransactions'
import type { MembershipAction, RecurringMembershipTransaction } from '../../types/nature'
import { loadErrorMessage, writeErrorMessage } from '../analysis/text'
import { ADJUSTABILITY_SOURCE_TEXT, ADJUSTABILITY_TEXT, categoryText } from '../classification/labels'
import { membershipRejections } from '../classification/membership'
import { Gap } from '../../ds/layout'

function TransactionLabel({ date, merchant, major, minor, amount }: {
  date: string; merchant: string; major: string; minor: string | null; amount: number
}) {
  return (
    <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5 break-words">
      <span className="tnum text-text-muted">{date}</span>
      <span className="min-w-0 font-medium text-text-primary">{merchant}</span>
      <span className="text-text-muted">{categoryText(major, minor)}</span>
      <span className="tnum text-text-secondary">{formatSignedWon(amount)}</span>
    </span>
  )
}

function MemberRow({ item, children }: { item: RecurringMembershipTransaction; children?: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-1.5 py-1.5 text-caption">
      <TransactionLabel date={item.date} merchant={item.merchant} major={item.effective_category_major} minor={item.effective_category_minor} amount={item.amount} />
      <div className="flex flex-wrap items-center gap-1.5">{children}</div>
    </li>
  )
}

const PAGE_SIZE = 20
const SELECTION_LIMIT = 1000

function SearchResults({ search, selection, setSelection, pending }: {
  search: string
  selection: Map<number, string>
  setSelection: (next: Map<number, string>) => void
  pending: boolean
}) {
  const [page, setPage] = useState(1)
  const result = useTransactionList({ search, type: '지출', page, per_page: PAGE_SIZE })
  if (result.isLoading) return <ListSkeleton rows={3} />
  if (result.error) return <ErrorState message={loadErrorMessage(result.error)} onRetry={() => void result.refetch()} />
  if (!result.data) return null
  const pages = Math.max(1, Math.ceil(result.data.total / PAGE_SIZE))
  return (
    <>
      {result.data.items.length === 0 ? <EmptyState message="검색된 지출이 없습니다." /> : (
        <ul className="divide-y divide-border-subtle" aria-label="검색 결과">
          {result.data.items.map((tx) => (
            <li key={tx.id} className="py-1.5">
              <label className="flex min-w-0 items-center gap-2 text-caption">
                <Checkbox className="shrink-0" checked={selection.has(tx.id)}
                  disabled={pending || (!selection.has(tx.id) && selection.size >= SELECTION_LIMIT)}
                  onCheckedChange={(checked) => {
                    const next = new Map(selection)
                    if (checked === true) next.set(tx.id, `${tx.date} ${tx.merchant}`)
                    else next.delete(tx.id)
                    setSelection(next)
                  }}
                />
                <TransactionLabel date={tx.date} merchant={tx.merchant} major={tx.effective_category_major} minor={tx.effective_category_minor} amount={tx.amount} />
              </label>
            </li>
          ))}
        </ul>
      )}
      {pages > 1 || page > 1 ? (
        <div className="flex flex-wrap items-center gap-2 text-caption text-text-muted">
          <Button size="sm" variant="outline" disabled={page === 1 || pending} onClick={() => setPage(page - 1)}>이전</Button>
          <span>{page} / {pages}쪽</span>
          <Button size="sm" variant="outline" disabled={page >= pages || pending} onClick={() => setPage(page + 1)}>다음</Button>
        </div>
      ) : null}
    </>
  )
}

export function RecurringCommitmentMembersPanel({ id, hasWrite }: { id: number; hasWrite: boolean }) {
  const query = useRecurringCommitmentMembers(id)
  const mutation = useEditCommitmentMembers()
  const [searchOpen, setSearchOpen] = useState(false)
  const [draftSearch, setDraftSearch] = useState('')
  const [search, setSearch] = useState('')
  const [selection, setSelection] = useState(new Map<number, string>())
  const [failure, setFailure] = useState<{ error: unknown; labels: Map<number, string> } | null>(null)
  const rejected = membershipRejections(failure?.error)

  async function change(action: MembershipAction, labels: Map<number, string>) {
    if (!hasWrite || mutation.isPending || labels.size === 0) return
    setFailure(null)
    try {
      await mutation.mutateAsync({ id, action, transactionIds: [...labels.keys()] })
      if (action === 'add') setSelection(new Map())
    } catch (error) {
      setFailure({ error, labels })
    }
  }

  if (query.isLoading) return <ListSkeleton rows={3} />
  if (query.error) return <ErrorState message={loadErrorMessage(query.error)} onRetry={() => void query.refetch()} />
  if (!query.data) return null
  const { members, excluded, excluded_count, overlap_count, overlaps, member_transaction_count } = query.data
  const writable = hasWrite && !mutation.isPending
  const single = (item: RecurringMembershipTransaction) => new Map([[item.transaction_id, `${item.date} ${item.merchant}`]])

  return (
    <div className="mt-2 flex min-w-0 flex-col gap-3 rounded-md border border-border-subtle bg-bg-inset p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="neutral">소속 {member_transaction_count}건</Badge>
        {overlap_count ? <Badge variant="warn">! 겹침 {overlap_count}건</Badge> : null}
        {excluded_count ? <Badge>제외됨 {excluded_count}건</Badge> : null}
        <Button size="sm" variant="outline" disabled={!writable} aria-expanded={searchOpen} onClick={() => setSearchOpen(!searchOpen)}>거래 검색해 넣기</Button>
      </div>
      {failure ? (
        <div role="alert" className="text-caption text-warn">
          {rejected.length ? (
            <>
              <p>소속을 바꾸지 않았습니다.</p>
              <ul>{rejected.map(({ id: txId, message }) => <li key={txId}>{failure.labels.get(txId) ?? `거래 #${txId}`} — {message}</li>)}</ul>
            </>
          ) : writeErrorMessage(failure.error)}
        </div>
      ) : null}
      {searchOpen ? (
        <div className="flex min-w-0 flex-col gap-2 rounded-md border border-border-subtle p-2">
          <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
            event.preventDefault()
            if (!writable) return
            const next = draftSearch.trim()
            if (next && next !== search) {
              setSearch(next)
              setSelection(new Map())
              setFailure(null)
            }
          }}>
            <Field label="지출 거래 검색">
              <Input value={draftSearch} onChange={(event) => setDraftSearch(event.target.value)} placeholder="거래처 또는 설명" disabled={!writable} />
            </Field>
            <Button type="submit" size="sm" variant="outline" disabled={!writable || !draftSearch.trim()}>검색</Button>
          </form>
          <p className="text-micro text-text-muted">선택한 거래는 규칙이나 기간과 관계없이 이 묶음에 직접 넣습니다. 이미 속한 묶음이 있으면 소속이 바뀝니다.</p>
          {search ? <SearchResults key={search} search={search} selection={selection} setSelection={setSelection} pending={!writable} /> : null}
          <div><Button size="sm" variant="outline" disabled={!writable || !selection.size} onClick={() => void change('add', selection)}>{selection.size}건 직접 넣기</Button></div>
        </div>
      ) : null}
      {members.length ? (
        <div>
          <p className="text-micro text-text-muted">이 묶음의 규칙과도 맞는 거래를 빼면 어떤 정기 지급 묶음에도 들어가지 않습니다. 이 규칙과 맞지 않는 직접 소속은 일반 규칙으로 돌아갑니다.</p>
          <ul className="divide-y divide-border-subtle" aria-label="소속 거래">
            {members.map((item) => <MemberRow key={item.transaction_id} item={item}>
              <Badge variant="neutral">{item.commitment_match === 'explicit' ? '직접 넣음' : '이름 규칙'}</Badge>
              {item.outside_period ? <Badge variant="warn">기간 밖</Badge> : null}
              {item.adjustability_source === 'category_commitment' ? <Badge variant="neutral">{ADJUSTABILITY_TEXT[item.adjustability]}<Gap />{ADJUSTABILITY_SOURCE_TEXT.category_commitment}</Badge> : null}
              {!item.membership_eligible ? <Badge variant="neutral">소속 변경 불가</Badge> : null}
              <Button size="sm" variant="ghost" disabled={!writable || !item.membership_eligible} onClick={() => void change('remove', single(item))}>묶음에서 빼기</Button>
            </MemberRow>)}
          </ul>
        </div>
      ) : <EmptyState message="이 묶음에 속한 거래가 없습니다." />}
      {excluded.length ? (
        <div>
          <h4 className="text-label font-semibold text-text-primary">제외됨</h4>
          <p className="text-micro text-text-muted">복원하면 우선순위에 따라 다른 묶음에 들어갈 수 있습니다.</p>
          <ul className="divide-y divide-border-subtle" aria-label="제외된 거래">
            {excluded.map((item) => <MemberRow key={item.transaction_id} item={item}>
              <Button size="sm" variant="ghost" disabled={!writable} onClick={() => void change('restore', single(item))}>규칙대로 복원</Button>
            </MemberRow>)}
          </ul>
        </div>
      ) : null}
      {overlaps.length ? (
        <details className="text-caption text-text-secondary">
          <summary className="cursor-pointer">겹침 {overlap_count}건 자세히</summary>
          <p className="mt-1 text-micro text-text-muted">정확히 같음 → 이 글자로 시작 → 이 글자 포함 → 카테고리 순입니다. 같은 방식이면 더 긴 글자가 우선이고 길이도 같으면 먼저 부여된 ID를 따릅니다.</p>
          <ul className="divide-y divide-border-subtle" aria-label="규칙이 겹친 거래">
            {overlaps.map((item) => <MemberRow key={item.transaction_id} item={item}>
              <Badge variant={item.rule_winner_id === id ? 'neutral' : 'warn'}>{item.rule_winner_id === id ? '이 묶음의 규칙이 먼저' : `먼저인 규칙: ${item.rule_winner_label}`}</Badge>
              <Badge variant="neutral">{item.resolved_commitment_id === id ? '현재 이 묶음' : item.resolved_commitment_id === null ? '현재 소속 없음' : '현재 다른 묶음'}</Badge>
            </MemberRow>)}
          </ul>
        </details>
      ) : null}
    </div>
  )
}
