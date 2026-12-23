import { Button } from '../../components/ui/button'
import { Badge } from '../../ds/Badge'
import { ListSkeleton } from '../../ds/Skeleton'
import { ErrorState } from '../../ds/States'
import { categoryIcon } from '../../ds/categoryIcon'
import { formatNetWon, formatSignedWon } from '../../ds/format'
import { IconCircle, Panel, Section } from '../../ds/layout'
import { useReviewPurchaseGateCandidate } from '../../hooks/useAnalytics'
import { useReviewItems } from '../../hooks/useMetrics'
import { useWriteAccess } from '../../hooks/useWriteAccess'
import type { ReviewItem } from '../../types/metrics'
import { formatDateKo, formatPeriodKo } from '../analysis/periods'
import { loadErrorMessage, withoutCodeNames } from '../analysis/text'
import { TransactionEditor } from '../transactions/TransactionEditor'
import { useTransactionSheet } from '../transactions/transactionSheetContext'

const REVIEW_STATUS_LABELS: Record<string, string> = {
  pending: '아직 안 봄',
  reviewed: '봤음',
  ignored: '넘김',
  snoozed: '나중에 다시',
  dismissed: '넘김',
}

function ReviewActions({ item }: { item: ReviewItem }) {
  const hasWrite = useWriteAccess()
  const review = useReviewPurchaseGateCandidate()
  if (item.subject !== 'transaction' || item.transaction_id == null || item.review_status !== 'pending') return null
  const transactionId = item.transaction_id
  function mark(status: 'reviewed' | 'ignored' | 'snoozed') {
    review.mutate(
      {
        // 기존 구매 단위 후보의 검토 키 (backend analytics_service._canonical_candidate_key)
        candidateKey: `transaction:${transactionId}`,
        data: { review_status: status, memo: null, ...(status === 'snoozed' ? { cooldown_days: 14 } : {}) },
      },
    )
  }
  return <>
    {([['reviewed', '봤음', '봤음으로 표시'], ['snoozed', '14일 뒤', '14일 뒤 다시'], ['ignored', '넘기기', '넘기기']] as const).map(([status, label, name]) => (
      <Button key={status} size="sm" variant="outline" aria-label={name} disabled={!hasWrite || review.isPending} onClick={() => mark(status)}>{label}</Button>
    ))}
    {review.error ? <span role="alert" className="text-caption text-warn">저장하지 못했습니다.</span> : null}
  </>
}

function ReviewRow({ item }: { item: ReviewItem }) {
  const isTransaction = item.subject === 'transaction'
  const sheet = useTransactionSheet()
  const status = item.review_status && item.review_status !== 'pending' ? REVIEW_STATUS_LABELS[item.review_status] ?? item.review_status : null
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3 border-t border-ui-border px-4 py-3 first:border-t-0">
      <div className="flex min-w-0 flex-1 basis-72 items-start gap-3">
        <IconCircle icon={categoryIcon(item.category)} />
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-x-1.5 text-label font-semibold">
            <span className="min-w-0 break-words">{isTransaction ? item.merchant ?? '거래처 없음' : item.category}</span>
            <span className="tnum">{formatNetWon(item.amount)}</span>
            <Badge variant="neutral">{item.subject_label}</Badge>{status ? <Badge variant="neutral">{status}</Badge> : null}
          </p>
          <p className="tnum text-caption text-muted-foreground">
            {isTransaction ? `${formatDateKo(item.date)} · ${item.category}` : `${formatPeriodKo(item.period)} · 기준 ${item.baseline_amount == null ? '없음' : formatNetWon(item.baseline_amount)}`}
            {item.change_amount != null ? ` · 기준 대비 ${formatSignedWon(item.change_amount)}` : ''}
          </p>
          <ul className="text-caption text-text-secondary">
            {item.listed_because.map((reason) => <li key={`${reason.source}-${reason.code}`}>{reason.code_label}{reason.detail ? `. ${reason.detail}` : ''}</li>)}
          </ul>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {isTransaction && item.transaction_id != null ? <Button size="sm" variant="outline" aria-label="이 거래 고치기" onClick={(event) => { if (item.transaction_id != null) sheet.open({ id: item.transaction_id, trigger: event.currentTarget }) }}>거래 보기</Button> : null}
        <ReviewActions item={item} />
      </div>
      {sheet.fallback && <TransactionEditor transactionId={sheet.fallback.id} trigger={sheet.fallback.trigger} onClose={sheet.clearFallback} />}
    </li>
  )
}

/** 사후 검토할 거래 (3.3: 구매 단위 후보 + 카테고리 지출 변화를 한 목록으로). 점수·위험도는 싣지 않는다. */
export function ReviewItemsCard({ period }: { period: string }) {
  const query = useReviewItems(period)
  const data = query.data
  return (
    <Section title="다시 볼 만한 거래" description="기록에서 눈에 띈 이유를 함께 적었습니다. 판단은 직접 합니다.">
      {query.isLoading ? <Panel className="p-5"><ListSkeleton rows={4} /></Panel>
        : query.error || !data ? <Panel className="p-5"><ErrorState message={loadErrorMessage(query.error)} onRetry={() => void query.refetch()} /></Panel>
          : data.data.items.length === 0 ? <Panel className="p-5 text-label text-muted-foreground">{data.status === 'not_imported' || data.status === 'no_transactions' ? data.status_label : `${Number(period.slice(5))}월에는 다시 볼 거래가 없습니다.`}</Panel>
            : <>
              <Panel><ul aria-label="사후 검토 목록">{data.data.items.map((item) => <ReviewRow key={`${item.subject}-${item.transaction_id ?? item.category}`} item={item} />)}</ul></Panel>
              <div className="grid gap-1 text-caption text-muted-foreground">
                {data.status !== 'ok' ? <p>{data.status_label}{data.status_reasons.length > 0 ? ` (${data.status_reasons.map((reason) => reason.label).join(', ')})` : ''}</p> : null}
                {data.data.truncated ? <p>전체 {data.data.total}건 중 일부만 보입니다.</p> : null}
                {data.basis.assumptions.length > 0 ? <details><summary className="cursor-pointer">이 목록의 기준</summary><ul className="mt-1 list-inside list-disc">{data.basis.assumptions.map((item) => <li key={item}>{withoutCodeNames(item)}</li>)}</ul></details> : null}
              </div>
            </>}
    </Section>
  )
}
