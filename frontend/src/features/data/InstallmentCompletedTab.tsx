import { useEffect, useState } from 'react'
import { Checkbox } from '../../components/ui/checkbox'
import { BulkBar } from '../../ds/BulkBar'
import { formatSignedWon } from '../../ds/format'
import { Pagination } from '../../ds/Pagination'
import { ListSkeleton } from '../../ds/Skeleton'
import { EmptyState, ErrorState } from '../../ds/States'
import { useInstallmentTransactionMappings } from '../../hooks/useTransactions'
import { useWriteAccess } from '../../hooks/useWriteAccess'
import { loadErrorMessage } from '../analysis/text'
import { WorkbenchCard as Card } from '../workbench/WorkbenchCard'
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
    <>
      <Card title="등록을 생략한 할부" meta="이미 종료된 것으로 확인한 거래입니다. 다시 검토하려면 거래를 선택하고 등록 생략을 취소하세요.">
        {query.isLoading ? <ListSkeleton rows={4} /> : query.error ? (
          <ErrorState message={loadErrorMessage(query.error)} onRetry={() => void query.refetch()} />
        ) : items.length ? (
          <>
            <label className="inline-flex items-center gap-2 text-caption text-muted-foreground">
              <Checkbox disabled={!hasWrite} checked={allSelected} onCheckedChange={() => setSelected(allSelected ? [] : ids)} />
              페이지 전체 선택
            </label>
            <ul className="mt-2 divide-y divide-border-subtle">
              {items.map((item) => (
                <li key={item.transaction_id}>
                  <label className="flex items-center gap-3 py-3 text-label">
                    <Checkbox
                      aria-label={`${item.date} ${item.merchant} 선택`}
                      disabled={!hasWrite}
                      checked={selected.includes(item.transaction_id)}
                      onCheckedChange={(checked) => setSelected(checked
                        ? [...selected, item.transaction_id]
                        : selected.filter((id) => id !== item.transaction_id))}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{item.merchant}</span>
                      <span className="block text-caption text-muted-foreground">{item.date} · {item.payment_method ?? '결제수단 미상'}</span>
                    </span>
                    <span className="tnum">{formatSignedWon(item.amount)}</span>
                  </label>
                </li>
              ))}
            </ul>
          </>
        ) : <EmptyState message="등록을 생략한 할부 거래가 없습니다" />}
        <Pagination page={page} perPage={PAGE_SIZE} total={query.data?.total ?? 0} onPageChange={(next) => { setSelected([]); setPage(next) }} />
      </Card>
      <BulkBar count={selected.length} onClear={() => setSelected([])}>
        <InstallmentCompletionButton
          key={selected.join(',')}
          rows={items.filter((item) => selected.includes(item.transaction_id))}
          disabled={query.isLoading || !!query.error}
          request={{ action: 'restore', transaction_ids: selected }}
          onReviewed={() => { setSelected([]); setPage(1) }}
        />
      </BulkBar>
    </>
  )
}
