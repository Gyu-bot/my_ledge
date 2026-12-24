import { useState } from 'react'
import { Badge } from '../../ds/Badge'
import { Button } from '../../components/ui/button'
import { ListSkeleton } from '../../ds/Skeleton'
import { ErrorState } from '../../ds/States'
import { categoryIcon } from '../../ds/categoryIcon'
import { formatNetWon, formatSignedWon } from '../../ds/format'
import { IconCircle, Panel, Section } from '../../ds/layout'
import { useReviewPurchaseGateCandidate } from '../../hooks/useAnalytics'
import { useReviewItems } from '../../hooks/useMetrics'
import { useWriteAccess } from '../../hooks/useWriteAccess'
import type { ReviewGroup, ReviewGroupCode, ReviewItem } from '../../types/metrics'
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

/** 카드 이름이 이미 말하는 이유. 줄마다 되풀이하지 않는다. */
const GROUP_REASONS: Record<ReviewGroupCode, string[]> = {
  possible_cancellation: ['possible_cancellation'],
  one_time_large: ['large_oneoff', 'new_merchant'],
  large_amount: ['large_oneoff'],
  merchant_increase: ['merchant_spike'],
  new_merchant: ['new_merchant'],
  category_change: ['discretionary_spike'],
}

/** 다른 이유도 함께 있을 때 줄에 붙이는 짧은 이름. */
const REASON_BADGES: Record<string, string> = {
  possible_cancellation: '취소 확인',
  large_oneoff: '큰 금액',
  new_merchant: '처음 간 곳',
  merchant_spike: '평소보다 많이 씀',
  discretionary_spike: '평소와 다른 카테고리',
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
  const others = [...new Set(item.listed_because.map((reason) => reason.code))].filter((code) => REASON_BADGES[code] && !GROUP_REASONS[item.review_group]?.includes(code))
  const status = item.review_status && item.review_status !== 'pending' ? REVIEW_STATUS_LABELS[item.review_status] ?? item.review_status : null
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3 border-t border-ui-border px-4 py-3 first:border-t-0">
      <div className="flex min-w-0 flex-1 basis-72 items-start gap-3">
        <IconCircle icon={categoryIcon(item.category)} />
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-x-1.5 text-label font-semibold">
            <span className="min-w-0 break-words">{isTransaction ? item.merchant ?? '거래처 없음' : item.category}</span>
            <span className="tnum">{formatNetWon(item.amount)}</span>
            {status ? <span className="text-caption font-normal text-muted-foreground">{status}</span> : null}
          </p>
          <p className="tnum text-caption text-muted-foreground">
            {isTransaction ? `${formatDateKo(item.date)}, ${item.category}` : `${formatPeriodKo(item.period)}, 기준 ${item.baseline_amount == null ? '없음' : formatNetWon(item.baseline_amount)}`}
            {item.change_amount != null ? `, 기준 대비 ${formatSignedWon(item.change_amount)}` : ''}
          </p>
          {others.length ? <ul aria-label="다른 이유" className="mt-1 flex flex-wrap gap-1">{others.map((code) => <li key={code}><Badge className="rounded-sm bg-muted px-1.5 py-0.5">{REASON_BADGES[code]}</Badge></li>)}</ul> : null}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 empty:hidden max-sm:[&>button]:px-2">
        {isTransaction && item.transaction_id != null ? <Button size="sm" variant="outline" aria-label="이 거래 고치기" onClick={(event) => { if (item.transaction_id != null) sheet.open({ id: item.transaction_id, trigger: event.currentTarget }) }}>거래 보기</Button> : null}
        <ReviewActions item={item} />
      </div>
      {sheet.fallback && <TransactionEditor transactionId={sheet.fallback.id} trigger={sheet.fallback.trigger} onClose={sheet.clearFallback} />}
    </li>
  )
}

const SHOWN = 3

/** 분류 하나. 건수와 합계는 응답 값이고, 안에는 금액이 큰 것부터 몇 건만 보인다. */
function ReviewGroupCard({ group, items }: { group: ReviewGroup; items: ReviewItem[] }) {
  const [all, setAll] = useState(false)
  const sorted = [...items].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))
  const shown = all ? sorted : sorted.slice(0, SHOWN)
  return <Panel>
    <div className="grid gap-0.5 border-b border-ui-border bg-muted/50 px-4 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h3 className="text-label font-semibold">{group.label} <span className="tnum font-normal text-muted-foreground">{group.item_count.toLocaleString('ko-KR')}건</span></h3>
        {group.transaction_amount_total != null ? <p className="tnum text-label font-semibold">{group.transaction_count < group.item_count ? <span className="mr-1.5 text-caption font-normal text-muted-foreground">거래 {group.transaction_count.toLocaleString('ko-KR')}건 합계</span> : null}{formatNetWon(group.transaction_amount_total)}</p> : null}
      </div>
      <p className="tnum text-caption text-muted-foreground">{group.description}{group.pending_count > 0 ? ` 아직 안 본 거래 ${group.pending_count.toLocaleString('ko-KR')}건.` : ''}</p>
    </div>
    {items.length < group.item_count ? <p className="tnum px-4 pt-3 text-caption text-muted-foreground">{items.length ? `${group.item_count.toLocaleString('ko-KR')}건 가운데 ${items.length.toLocaleString('ko-KR')}건만 받아 왔습니다.` : '이달 항목이 많아 이 묶음의 거래는 받아 오지 못했습니다.'}</p> : null}
    <ul aria-label={`${group.label} 목록`}>{shown.map((item) => <ReviewRow key={`${item.subject}-${item.transaction_id ?? item.category}`} item={item} />)}</ul>
    {sorted.length > SHOWN ? <div className="border-t border-ui-border px-4 py-2.5"><Button size="sm" variant="outline" aria-expanded={all} aria-label={`${group.label} ${all ? '접기' : '나머지 보기'}`} onClick={() => setAll(!all)}>{all ? '금액이 큰 거래만 보기' : `나머지 ${sorted.length - SHOWN}건 보기`}</Button></div> : null}
  </Panel>
}

/** 사후 검토할 거래를 분류별 카드로 (3.3: 구매 단위 후보 + 카테고리 지출 변화). 점수·위험도는 싣지 않는다. */
export function ReviewItemsCard({ period }: { period: string }) {
  const query = useReviewItems(period)
  const data = query.data
  return (
    <Section title="다시 볼 만한 거래">
      {query.isLoading ? <Panel className="p-5"><ListSkeleton rows={4} /></Panel>
        : query.error || !data ? <Panel className="p-5"><ErrorState message={loadErrorMessage(query.error)} onRetry={() => void query.refetch()} /></Panel>
          : data.data.items.length === 0 ? <Panel className="p-5 text-label text-muted-foreground">{data.status === 'not_imported' || data.status === 'no_transactions' ? data.status_label : `${Number(period.slice(5))}월에는 다시 볼 거래가 없습니다.`}</Panel>
            : <>
              <div className="grid items-start gap-3.5 lg:grid-cols-2 [&>*]:min-w-0">
                {data.data.groups.filter((group) => group.item_count > 0).map((group) => <ReviewGroupCard key={group.code} group={group} items={data.data.items.filter((item) => item.review_group === group.code)} />)}
              </div>
              <div className="grid gap-1 text-caption text-muted-foreground">
                {data.status !== 'ok' ? <p>{data.status_label}{data.status_reasons.length > 0 ? ` (${data.status_reasons.map((reason) => reason.label).join(', ')})` : ''}</p> : null}
                {data.data.truncated ? <p>전체 {data.data.total.toLocaleString('ko-KR')}건 가운데 {data.data.items.length.toLocaleString('ko-KR')}건까지 목록에 있습니다. 건수와 합계는 전체 기준입니다.</p> : null}
                {data.basis.assumptions.length > 0 ? <details><summary className="cursor-pointer">이 목록의 기준</summary><ul className="mt-1 list-inside list-disc">{data.basis.assumptions.map((item) => <li key={item}>{withoutCodeNames(item)}</li>)}</ul></details> : null}
              </div>
            </>}
    </Section>
  )
}
