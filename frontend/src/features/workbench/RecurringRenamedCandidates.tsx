import { useState } from 'react'
import { Badge } from '../../ds/Badge'
import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { formatSignedWon } from '../../ds/format'
import { ListSkeleton } from '../../ds/Skeleton'
import { EmptyState, ErrorState } from '../../ds/States'
import { useEditCommitmentMembers, useRecurringRenamedCandidates, useReviewRecurringRenamedCandidate } from '../../hooks/useNature'
import { useWriteAccess } from '../../hooks/useWriteAccess'
import type { RecurringCandidateReviewStatus, RecurringRenamedCandidate } from '../../types/nature'
import { loadErrorMessage, writeErrorMessage } from '../analysis/text'
import { membershipRejections } from '../classification/membership'

type Action = 'add' | RecurringCandidateReviewStatus

export function RecurringRenamedCandidates() {
  const [showDismissed, setShowDismissed] = useState(false)
  const [failure, setFailure] = useState<{ key: string; error: unknown } | null>(null)
  const query = useRecurringRenamedCandidates(showDismissed)
  const edit = useEditCommitmentMembers()
  const review = useReviewRecurringRenamedCandidate()
  const hasWrite = useWriteAccess()
  const busy = edit.isPending || review.isPending || query.isPlaceholderData
  const items = query.data?.items ?? []
  const pendingCount = items.filter((item) => item.review_status === 'pending').length
  const dismissedCount = query.data?.dismissed_count ?? 0
  const visible = items.filter((item) => showDismissed || item.review_status === 'pending')

  async function change(item: RecurringRenamedCandidate, action: Action) {
    if (busy || !hasWrite) return
    setFailure(null)
    try {
      if (action === 'add') {
        await edit.mutateAsync({ id: item.commitment_id, action: 'add', transactionIds: item.transaction_ids })
      } else {
        await review.mutateAsync({ key: item.candidate_key, data: { commitment_id: item.commitment_id, review_status: action } })
      }
    } catch (error) {
      setFailure({ key: item.candidate_key, error })
    }
  }

  return (
    <details className="mb-3 rounded-lg border border-border bg-bg-inset px-3 py-2">
      <summary className="cursor-pointer text-caption font-medium text-text-primary">
        이름이 바뀐 정기 결제 후보{' '}
        {query.data && <Badge>검토 대기 {pendingCount}건</Badge>}
        {query.isError && <Badge variant="warn">불러오기 실패</Badge>}
      </summary>
      <div className="mt-2 flex flex-col gap-2">
        <p className="text-caption text-text-muted">이전 묶음과 결제수단·금액·결제일이 비슷한 거래입니다. 직접 넣기 전에는 소속이나 규칙이 바뀌지 않습니다.</p>
        {query.data && <label className="flex w-fit items-center gap-2 text-caption text-text-secondary">
          <Checkbox checked={showDismissed} onCheckedChange={(checked) => setShowDismissed(checked === true)} />
          기각한 후보 보기 ({dismissedCount}건)
        </label>}
        {query.isLoading ? <ListSkeleton rows={2} /> : query.error ? (
          <ErrorState message={loadErrorMessage(query.error)} onRetry={() => void query.refetch()} />
        ) : visible.length === 0 ? (
          <EmptyState message={query.isPlaceholderData ? '후보를 불러오는 중입니다.' : '표시할 후보가 없습니다.'} />
        ) : (
          <ul aria-label="이름이 바뀐 정기 결제 후보 목록" className="flex flex-col gap-2">
            {visible.map((item) => {
              const dismissed = item.review_status === 'dismissed'
              const hasFailure = failure?.key === item.candidate_key
              const rejected = hasFailure ? membershipRejections(failure.error) : []
              return (
                <li key={item.candidate_key} className="flex flex-col gap-2 rounded-md border border-border bg-bg-surface p-3">
                  <div className="flex flex-wrap items-center gap-2 text-caption">
                    <span className="font-medium text-text-primary">{item.merchant}</span>
                    <span className="text-text-secondary">대상 묶음 · {item.commitment_name}</span>
                    <Badge>{item.payment_method}</Badge>
                    {dismissed && <Badge>기각됨</Badge>}
                  </div>
                  <p className="text-caption text-text-secondary">{item.evidence.summary}</p>
                  <details className="text-caption text-text-secondary">
                    <summary className="cursor-pointer">후보 거래 {item.evidence.observed_count}건 자세히</summary>
                    <ul className="mt-1 space-y-1 pl-3">
                      {item.transactions.map((tx) => (
                        <li key={tx.transaction_id} className="flex flex-wrap gap-x-2 tabular-nums">
                          <span>{tx.date}</span><span>{tx.merchant}</span><span>{formatSignedWon(tx.amount)}</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                  {hasFailure && (
                    <div role="alert" className="text-caption text-expense">
                      {rejected.length ? (
                        <>
                          <p>아무 거래도 묶음에 넣지 않았습니다.</p>
                          <ul className="pl-3">
                            {rejected.map(({ id, message }) => {
                              const tx = item.transactions.find((row) => row.transaction_id === id)
                              return <li key={id}>{tx ? `${tx.date} ${tx.merchant}` : `거래 #${id}`} — {message}</li>
                            })}
                          </ul>
                        </>
                      ) : writeErrorMessage(failure.error)}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {dismissed ? (
                      <Button size="sm" variant="outline" disabled={!hasWrite || busy} onClick={() => void change(item, 'pending')}>복원</Button>
                    ) : (
                      <>
                        <Button size="sm" variant="outline" disabled={!hasWrite || busy} onClick={() => void change(item, 'add')}>묶음에 넣기</Button>
                        <Button size="sm" variant="outline" disabled={!hasWrite || busy} onClick={() => void change(item, 'dismissed')}>기각</Button>
                      </>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </details>
  )
}
