import { useEffect, useState } from 'react'
import { Checkbox } from '../../components/ui/checkbox'
import { BulkBar } from '../../ds/BulkBar'
import { formatSignedWon } from '../../ds/format'
import { Gap, Panel, Section } from '../../ds/layout'
import { Pagination } from '../../ds/Pagination'
import { ListSkeleton } from '../../ds/Skeleton'
import { EmptyState, ErrorState } from '../../ds/States'
import { useInstallmentTransactionMappings } from '../../hooks/useTransactions'
import { useWriteAccess } from '../../hooks/useWriteAccess'
import { formatDateKo } from '../analysis/periods'
import { loadErrorMessage } from '../analysis/text'
import { InstallmentCompletionButton } from './InstallmentCompletionButton'

const PAGE_SIZE = 40

export function InstallmentCompletedTab() {
  const hasWrite = useWriteAccess()
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<number[]>([])
  const query = useInstallmentTransactionMappings({ completed_only: true, page, per_page: PAGE_SIZE })
  useEffect(() => {
    if (!query.data) return
    const visible = new Set(query.data.items.map((item) => item.transaction_id))
    setSelected((current) => current.filter((id) => visible.has(id)))
  }, [query.data])
  const items = query.data?.items ?? []
  const ids = items.map((item) => item.transaction_id)
  const allSelected = ids.every((id) => selected.includes(id))

  return (
    <Section level={3} title="등록하지 않은 할부" description="이미 끝난 것으로 확인해 계획을 만들지 않은 거래입니다. 다시 보려면 골라서 되돌리세요.">
      {query.isLoading ? <ListSkeleton rows={4} /> : query.error ? (
        <ErrorState message={loadErrorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : items.length === 0 ? <Panel className="p-5"><EmptyState message="등록하지 않은 할부 거래가 없습니다." /></Panel> : (
        <Panel>
          <label className="flex items-center gap-3 border-b border-ui-border bg-bg-side px-4 py-2 text-caption text-muted-foreground md:px-[18px]">
            <Checkbox disabled={!hasWrite} checked={allSelected} onCheckedChange={() => setSelected(allSelected ? [] : ids)} />이 쪽 모두 고르기
          </label>
          <ul aria-label="등록하지 않은 할부">
            {items.map((item) => (
              <li key={item.transaction_id} className="border-t border-ui-border first:border-t-0">
                <label className="flex items-center gap-3 px-4 py-3 text-label hover:bg-bg-hover md:px-[18px]">
                  <Checkbox aria-label={`${item.date} ${item.merchant} 선택`} disabled={!hasWrite} checked={selected.includes(item.transaction_id)}
                    onCheckedChange={(checked) => setSelected(checked ? [...selected, item.transaction_id] : selected.filter((id) => id !== item.transaction_id))} />
                  <span className="min-w-0 flex-1">
                    <span className="block break-words font-semibold">{item.merchant}</span>
                    <span className="tnum block text-caption text-muted-foreground">{formatDateKo(item.date)}<Gap />{item.payment_method ?? '결제수단 기록 없음'}</span>
                  </span>
                  <span className="tnum whitespace-nowrap font-semibold">{formatSignedWon(item.amount)}</span>
                </label>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <Pagination page={page} perPage={PAGE_SIZE} total={query.data?.total ?? 0} onPageChange={(next) => { setSelected([]); setPage(next) }} />
      <BulkBar count={selected.length} onClear={() => setSelected([])}>
        <InstallmentCompletionButton key={selected.join(',')} rows={items.filter((item) => selected.includes(item.transaction_id))}
          disabled={query.isLoading || !!query.error} request={{ action: 'restore', transaction_ids: selected }}
          onReviewed={() => { setSelected([]); setPage(1) }} />
      </BulkBar>
    </Section>
  )
}
