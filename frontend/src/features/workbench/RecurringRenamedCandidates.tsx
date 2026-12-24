import { useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { Badge } from '../../ds/Badge'
import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { formatNetWon, formatSignedWon } from '../../ds/format'
import { Meta, Section } from '../../ds/layout'
import { ErrorState } from '../../ds/States'
import { useEditCommitmentMembers, useRecurringRenamedCandidates, useReviewRecurringRenamedCandidate } from '../../hooks/useNature'
import { useWriteAccess } from '../../hooks/useWriteAccess'
import type { RecurringCandidateReviewStatus, RecurringRenamedCandidate } from '../../types/nature'
import { formatDateKo } from '../analysis/periods'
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

  // 확인할 것도, 기각해 둔 것도 없으면 자리를 차지하지 않는다.
  if (query.isLoading || (!query.error && !showDismissed && pendingCount === 0 && dismissedCount === 0)) return null

  return (
    <Section level={3} title="이름이 바뀐 정기 결제 후보" help="묶음의 마지막 결제 뒤에 다른 이름으로 이어진 것으로 보이는 거래입니다. 후보마다 올라온 이유를 적습니다. 직접 넣기 전에는 소속이나 규칙이 바뀌지 않습니다."
      action={<>
        {query.data && (dismissedCount > 0 || showDismissed) ? <label className="flex w-fit items-center gap-2 text-caption text-muted-foreground">
          <Checkbox checked={showDismissed} onCheckedChange={(checked) => setShowDismissed(checked === true)} />
          기각한 후보도 보기
        </label> : null}
      </>}>
      {query.error ? (
        <ErrorState message={loadErrorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : visible.length === 0 ? (
        <p className="text-caption text-muted-foreground">{query.isPlaceholderData ? '후보를 불러오는 중입니다.' : '표시할 후보가 없습니다.'}</p>
      ) : (
        <ul aria-label="이름이 바뀐 정기 결제 후보 목록" className="grid gap-2.5">
          {visible.map((item) => {
            const dismissed = item.review_status === 'dismissed'
            const hasFailure = failure?.key === item.candidate_key
            const rejected = hasFailure ? membershipRejections(failure.error) : []
            return (
              <li key={item.candidate_key} className="grid gap-2 rounded-lg bg-accent-bg px-4 py-3 text-caption">
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-label font-semibold">{item.merchant}</span>
                    <ArrowRight aria-hidden="true" className="size-3.5" />
                    <span className="sr-only">대상 묶음</span><span>{item.commitment_name}</span>
                    <span className="text-text-secondary">{item.payment_method}</span>
                    {dismissed && <Badge>기각됨</Badge>}
                  </div>
                  <div className="ml-auto flex flex-wrap gap-1.5">
                    {dismissed ? (
                      <Button size="sm" variant="outline" disabled={!hasWrite || busy} onClick={() => void change(item, 'pending')}>복원</Button>
                    ) : (
                      <>
                        <Button size="sm" variant="outline" disabled={!hasWrite || busy} onClick={() => void change(item, 'add')}>묶음에 넣기</Button>
                        <Button size="sm" variant="outline" disabled={!hasWrite || busy} onClick={() => void change(item, 'dismissed')}>기각</Button>
                      </>
                    )}
                  </div>
                </div>
                <p className="tnum text-text-secondary"><Meta parts={[
                  <strong key="basis" className="font-semibold text-foreground">{item.evidence.match_basis_label}</strong>,
                  `결제 금액 ${formatNetWon(item.evidence.reference_amount_median)} → ${formatNetWon(item.evidence.candidate_amount_median)}`,
                  `결제일 차이 최대 ${item.evidence.max_day_diff}일`,
                ]} /></p>
                <details className="text-text-secondary">
                  <summary className="cursor-pointer">후보 거래 {item.evidence.observed_count}건 보기</summary>
                  <ul className="tnum mt-1 space-y-1 pl-3">
                    {item.transactions.map((tx) => (
                      <li key={tx.transaction_id} className="flex flex-wrap gap-x-2">
                        <span>{formatDateKo(tx.date)}</span><span>{tx.merchant}</span><span>{formatSignedWon(tx.amount)}</span>
                      </li>
                    ))}
                  </ul>
                </details>
                {hasFailure && (
                  <div role="alert" className="text-expense">
                    {rejected.length ? (
                      <>
                        <p>아무 거래도 묶음에 넣지 않았습니다.</p>
                        <ul className="pl-3">
                          {rejected.map(({ id, message }) => {
                            const tx = item.transactions.find((row) => row.transaction_id === id)
                            return <li key={id}>{tx ? `${formatDateKo(tx.date)} ${tx.merchant}` : `거래 ${id}`}: {message}</li>
                          })}
                        </ul>
                      </>
                    ) : writeErrorMessage(failure.error)}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </Section>
  )
}
