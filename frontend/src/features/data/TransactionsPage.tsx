import { useCallback, useEffect, useState } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import type { RowSelectionState } from '@tanstack/react-table'
import { Button } from '../../components/ui/button'
import { InfoTooltip } from '../../components/ui/info-tooltip'
import { Skeleton } from '../../components/ui/skeleton'
import { categoryIcon } from '../../ds/categoryIcon'
import { formatNetWon, formatSignedWon, formatWon } from '../../ds/format'
import { Chips, Figures, FiguresSkeleton, PageBody, Panel, type Figure } from '../../ds/layout'
import { useTransactionFilterOptions, useTransactionList } from '../../hooks/useTransactions'
import { useWriteAccess } from '../../hooks/useWriteAccess'
import { cn } from '../../lib/utils'
import { PageHeader } from '../../shell/PageHeader'
import type { TransactionListSummary, TransactionResponse } from '../../types/transaction'
import { formatDateKo } from '../analysis/periods'
import { loadErrorMessage } from '../analysis/text'
import { TransactionEditor } from '../transactions/TransactionEditor'
import { useTransactionSheet } from '../transactions/transactionSheetContext'
import { TransactionLedgerBulkBar } from './TransactionLedgerBulkBar'
import { TransactionLedgerFilters } from './TransactionLedgerFilters'
import { TransactionLedgerTable } from './TransactionLedgerTable'
import { LEDGER_PAGE_SIZE, isLedgerFlagOn, ledgerListParams, readLedgerFilters, positiveLedgerInteger, writeLedgerFilters, type LedgerFilters } from './transactionLedgerQuery'

const ALL_CATEGORIES = 'all'

function periodText(applied: LedgerFilters) {
  if (applied.start_date && applied.end_date) return `${formatDateKo(applied.start_date)} ~ ${formatDateKo(applied.end_date)}`
  if (applied.start_date) return `${formatDateKo(applied.start_date)}부터`
  if (applied.end_date) return `${formatDateKo(applied.end_date)}까지`
  return '전체 기간'
}

/** 고른 조건 전체의 합계(서버 계산)와 고른 거래의 합. */
function LedgerFigures({ summary, total, selected }: { summary?: TransactionListSummary | null; total: number; selected: TransactionResponse[] }) {
  const items: Figure[] = []
  if (summary) {
    const { totals } = summary
    const partial = summary.amount_basis === 'matching_flow_lines' ? '조건에 맞는 부분만 더한 값' : null
    items.push({ label: '지출 합계', value: formatNetWon(totals.expense_net), note: partial ?? '환불을 뺀 값', help: '고른 조건에 맞는 거래 전체의 합입니다. 다른 페이지의 거래도 들어 있습니다.' })
    if (totals.income !== 0) items.push({ label: '수입 합계', value: formatNetWon(totals.income), note: partial })
    if (totals.transfer_in !== 0 || totals.transfer_out !== 0) {
      items.push({ label: '이체', value: `나감 ${formatWon(totals.transfer_out)}`, note: `들어옴 ${formatWon(totals.transfer_in)}`, help: '이체는 수입·지출 합계에 넣지 않습니다.' })
    }
  }
  const excluded = summary?.totals.excluded_transaction_count ?? 0
  items.push({ label: '거래', value: `${total.toLocaleString('ko-KR')}건`, note: excluded > 0 ? `합계에서 뺀 거래 ${excluded}건` : undefined, help: excluded > 0 ? '원화가 아니거나 삭제·병합된 거래는 목록에 보여도 합계에는 넣지 않습니다.' : undefined })
  if (selected.length > 0) {
    const counted = selected.filter((row) => row.currency.toUpperCase() === 'KRW' && !row.is_deleted)
    items.push({
      label: '선택한 거래', value: formatSignedWon(counted.reduce((sum, row) => sum + row.amount, 0)),
      note: counted.length < selected.length ? `${selected.length}건 중 원화·미삭제 ${counted.length}건의 합` : `고른 ${selected.length}건의 합`,
    })
  }
  return <Figures label="조건 합계" items={items} />
}

/** 카테고리별 건수. 누르면 바로 그 카테고리만 본다. */
function CategoryChips({ counts, applied, onApply }: {
  counts: TransactionListSummary['category_counts']; applied: LedgerFilters; onApply: (filters: LedgerFilters) => void
}) {
  const current = applied.category_major
  const listed = current !== undefined && !counts.some((item) => item.category_major === current)
    ? [...counts, { category_major: current, transaction_count: 0 }] : counts
  return (
    <Chips
      label="카테고리로 좁히기"
      className="max-sm:no-scrollbar max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:pb-0.5 [&>button]:shrink-0"
      value={current === undefined ? ALL_CATEGORIES : `=${current}`}
      onChange={(value) => onApply({ ...applied, category_major: value === ALL_CATEGORIES ? undefined : value.slice(1), category_minor: undefined })}
      options={[
        { value: ALL_CATEGORIES, label: '전체', count: counts.reduce((sum, item) => sum + item.transaction_count, 0) },
        ...listed.map((item) => ({ value: `=${item.category_major}`, label: item.category_major || '대분류 없음', count: item.transaction_count, icon: categoryIcon(item.category_major) })),
      ]}
    />
  )
}

function RowsView({ applied, page }: { applied: LedgerFilters; page: number }) {
  const hasWrite = useWriteAccess()
  const filterOptions = useTransactionFilterOptions()
  const [searchParams, setSearchParams] = useSearchParams()
  const transactionId = positiveLedgerInteger(searchParams.get('transaction_id'))
  const [selection, setSelection] = useState<RowSelectionState>({})
  const [bulkBusy, setBulkBusy] = useState(false)
  // 조건이나 페이지가 바뀌면 고른 거래를 비운다.
  const viewKey = JSON.stringify([applied, page])
  const [selectionKey, setSelectionKey] = useState(viewKey)
  if (selectionKey !== viewKey) {
    setSelectionKey(viewKey)
    setSelection({})
  }
  const sheet = useTransactionSheet()

  const list = useTransactionList(ledgerListParams(applied, page), { keepPrevious: true })
  const stale = list.isPlaceholderData === true
  const sort = ledgerListParams(applied, page).sort
  const rows = list.data?.items ?? []
  const selectedRows = rows.filter((row) => selection[row.id])
  const total = list.data?.total ?? 0
  const maxPage = Math.max(1, Math.ceil(total / LEDGER_PAGE_SIZE))
  const { open: openSheet, hosted } = sheet
  const openTransaction = useCallback((id: number, trigger?: HTMLElement) => {
    openSheet({ id, trigger, allowDelete: true })
  }, [openSheet])

  useEffect(() => {
    if (!hosted || transactionId === null) return
    openSheet({ id: transactionId, allowDelete: true, onClose: () => {
      setSearchParams((current) => {
        const next = new URLSearchParams(current)
        next.delete('transaction_id')
        return next
      }, { replace: true })
    } })
  }, [hosted, transactionId, openSheet, setSearchParams])

  function writeParams(update: (next: URLSearchParams) => void) {
    setSearchParams((current) => {
      const next = new URLSearchParams(current)
      update(next)
      return next
    }, { replace: true })
  }

  function closeEditor() {
    sheet.clearFallback()
    if (transactionId !== null) writeParams((next) => next.delete('transaction_id'))
  }

  function applyFilters(filters: LedgerFilters) {
    writeParams((next) => writeLedgerFilters(next, filters))
  }

  function setPage(next: number) {
    writeParams((params) => {
      if (next === 1) params.delete('page')
      else params.set('page', String(next))
    })
  }

  if (isLedgerFlagOn(applied.uncategorized_major) && list.data && !list.isFetching && !list.error && page > maxPage && !rows.length) {
    const next = new URLSearchParams(searchParams)
    if (maxPage === 1) next.delete('page')
    else next.set('page', String(maxPage))
    return <Navigate to={{ search: next.toString() }} replace />
  }

  const openId = sheet.fallback?.id ?? (hosted ? null : transactionId)

  return (
    <PageBody className="gap-5 md:gap-6 xl:gap-6">
      <div className="grid gap-3">
        {list.isLoading ? <div aria-hidden="true" className="flex h-[34px] gap-2 overflow-hidden sm:h-[76px] sm:flex-wrap">{Array.from({ length: 14 }, (_, index) => <Skeleton key={index} className="h-[34px] w-24 shrink-0 rounded-full" />)}</div>
          : list.data?.summary ? <CategoryChips counts={list.data.summary.category_counts} applied={applied} onApply={applyFilters} /> : null}
        <TransactionLedgerFilters applied={applied} options={filterOptions.data} onApply={applyFilters} disabled={bulkBusy} />
      </div>
      {list.isLoading ? <FiguresSkeleton labels={['지출 합계', '수입 합계', '이체', '거래']} /> : list.data ? <LedgerFigures summary={list.data.summary} total={total} selected={selectedRows} /> : null}
      <section aria-label="거래 목록" aria-busy={list.isLoading || stale} className={cn('grid min-w-0 gap-3', stale && 'opacity-60')}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-center gap-1">
            <h2 className="text-title focus-visible:outline-none" tabIndex={-1} data-ledger-list-heading="">거래 목록</h2>
            <InfoTooltip label="거래 목록" content="행을 누르거나 거래처에서 Enter를 누르면 편집창이 열립니다." />
          </div>
          {list.data ? <p className="tnum text-caption text-muted-foreground">{rows.length.toLocaleString('ko-KR')} / {total.toLocaleString('ko-KR')}건</p> : null}
        </div>
        {list.isLoading ? (
          <Panel aria-label="거래 불러오는 중" className="grid gap-3 p-4">
            {Array.from({ length: 12 }, (_, index) => <Skeleton key={index} className="h-9" />)}
          </Panel>
        ) : list.error ? (
          <div role="alert" className="grid justify-items-start gap-2 py-3 text-label">
            <p>{loadErrorMessage(list.error)}</p>
            <Button variant="outline" size="sm" onClick={() => void list.refetch()}>다시 시도</Button>
          </div>
        ) : rows.length > 0 ? (
          <Panel>
            <TransactionLedgerTable rows={rows} selection={selection} onSelectionChange={setSelection} disabled={bulkBusy || stale}
              onOpen={openTransaction} dayTotals={list.data?.summary?.day_totals} groupByDay={sort === 'date_desc' || sort === 'date_asc'} />
          </Panel>
        ) : (
          <Panel className="py-10 text-center text-label text-muted-foreground">조건에 맞는 거래가 없습니다.</Panel>
        )}
        {!list.isLoading && !list.error && (maxPage > 1 || page > 1) && (
          <nav aria-label="거래 페이지 이동" className="flex flex-wrap items-center justify-between gap-2">
            <span className="tnum text-caption text-muted-foreground">{page} / {maxPage} 페이지</span>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" disabled={bulkBusy || page <= 1} onClick={() => setPage(Math.min(page - 1, maxPage))}>이전</Button>
              <Button size="sm" variant="outline" disabled={bulkBusy || page >= maxPage} onClick={() => setPage(page + 1)}>다음</Button>
            </div>
          </nav>
        )}
      </section>

      {selectedRows.length > 0 && (
        <TransactionLedgerBulkBar rows={selectedRows} categories={filterOptions.data?.category_options ?? []} hasWrite={hasWrite}
          onClear={() => setSelection({})} onBusyChange={setBulkBusy} />
      )}
      {openId !== null && <TransactionEditor transactionId={openId} trigger={sheet.fallback?.trigger} onClose={closeEditor} allowDelete />}
    </PageBody>
  )
}

export function TransactionsPage() {
  const [searchParams] = useSearchParams()
  // 예전 "그룹 보기" 주소는 정기 지급 묶음으로 이어진다.
  if (searchParams.get('view') === 'groups') return <Navigate to="/cleanup/recurring" replace />
  const applied = readLedgerFilters(searchParams)
  const page = positiveLedgerInteger(searchParams.get('page')) ?? 1

  return (
    <>
      <PageHeader title="거래 원장" lead={periodText(applied)} meta={<Link to="/cleanup/inbox" className="text-label text-accent hover:underline">분류하러 가기</Link>} />
      <RowsView applied={applied} page={page} />
    </>
  )
}
