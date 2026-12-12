import { InfoTooltip } from '../../components/ui/info-tooltip'
import { useCallback, useEffect, useState } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import type { RowSelectionState } from '@tanstack/react-table'
import { Button } from '../../components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/card'
import { Skeleton } from '../../components/ui/skeleton'
import { useTransactionFilterOptions, useTransactionList } from '../../hooks/useTransactions'
import { useWriteAccess } from '../../hooks/useWriteAccess'
import { loadErrorMessage } from '../analysis/text'
import { TransactionEditor } from '../transactions/TransactionEditor'
import { useTransactionSheet } from '../transactions/transactionSheetContext'
import { TransactionLedgerBulkBar } from './TransactionLedgerBulkBar'
import { TransactionLedgerFilters } from './TransactionLedgerFilters'
import { TransactionLedgerTable } from './TransactionLedgerTable'
import { LEDGER_PAGE_SIZE, isLedgerFlagOn, ledgerListParams, readLedgerFilters, positiveLedgerInteger, writeLedgerFilters, type LedgerFilters } from './transactionLedgerQuery'

function RowsView({ applied, page }: { applied: LedgerFilters; page: number }) {
  const hasWrite = useWriteAccess()
  const filterOptions = useTransactionFilterOptions()
  const [searchParams, setSearchParams] = useSearchParams()
  const transactionId = positiveLedgerInteger(searchParams.get('transaction_id'))
  const [selection, setSelection] = useState<RowSelectionState>({})
  const [bulkBusy, setBulkBusy] = useState(false)
  const sheet = useTransactionSheet()

  const list = useTransactionList(ledgerListParams(applied, page))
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
    setSelection({})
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
    <div className="flex min-w-0 flex-col gap-4">
      <TransactionLedgerFilters applied={applied} options={filterOptions.data} onApply={applyFilters} disabled={bulkBusy} />
      <Card>
        <CardHeader>
          <div className="flex items-center gap-1">
            <CardTitle tabIndex={-1} data-ledger-list-heading="">거래 목록</CardTitle>
            <InfoTooltip label="거래 목록" content="행을 누르거나 거래처에서 Enter를 누르면 편집창이 열립니다." />
          </div>
          <CardDescription>{rows.length.toLocaleString('ko-KR')} / {total.toLocaleString('ko-KR')}건</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {list.isLoading ? (
            <div aria-label="거래 불러오는 중" className="grid gap-2">
              {Array.from({ length: 6 }, (_, index) => <Skeleton key={index} className="h-8" />)}
            </div>
          ) : list.error ? (
            <div role="alert" className="grid justify-items-start gap-2 py-3 text-sm">
              <p>{loadErrorMessage(list.error)}</p>
              <Button variant="outline" size="sm" onClick={() => void list.refetch()}>다시 시도</Button>
            </div>
          ) : rows.length > 0 ? (
            <TransactionLedgerTable rows={rows} selection={selection} onSelectionChange={setSelection} disabled={bulkBusy}
              onOpen={openTransaction} />
          ) : (
            <p className="py-6 text-center text-sm text-muted-foreground">조건에 맞는 거래가 없습니다.</p>
          )}
          {!list.isLoading && !list.error && (maxPage > 1 || page > 1) && (
            <nav aria-label="거래 페이지 이동" className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs tabular-nums text-muted-foreground">{page} / {maxPage} 페이지</span>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" disabled={bulkBusy || page <= 1} onClick={() => setPage(Math.min(page - 1, maxPage))}>이전</Button>
                <Button size="sm" variant="outline" disabled={bulkBusy || page >= maxPage} onClick={() => setPage(page + 1)}>다음</Button>
              </div>
            </nav>
          )}
        </CardContent>
      </Card>

      {selectedRows.length > 0 && (
        <TransactionLedgerBulkBar rows={selectedRows} categories={filterOptions.data?.category_options ?? []} hasWrite={hasWrite}
          onClear={() => setSelection({})} onBusyChange={setBulkBusy} />
      )}
      {openId !== null && <TransactionEditor transactionId={openId} trigger={sheet.fallback?.trigger} onClose={closeEditor} allowDelete />}
    </div>
  )
}

export function TransactionsPage() {
  const [searchParams] = useSearchParams()
  // 예전 "그룹 보기" 주소는 정기 지급 묶음으로 이어진다.
  if (searchParams.get('view') === 'groups') return <Navigate to="/data/nature?tab=recurring" replace />
  const applied = readLedgerFilters(searchParams)
  const page = positiveLedgerInteger(searchParams.get('page')) ?? 1

  return (
    <>
      <header className="mb-3 flex flex-wrap items-baseline justify-between gap-2 px-0 pt-2">
        <h1 className="text-title text-foreground">거래 원장</h1>
        <Link to="/data/inbox" className="text-sm text-transfer hover:underline">분류 큐로</Link>
      </header>
      <RowsView key={JSON.stringify([applied, page])} applied={applied} page={page} />
    </>
  )
}
