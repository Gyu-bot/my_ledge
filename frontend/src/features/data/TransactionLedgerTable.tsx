import { useMemo } from 'react'
import { flexRender, getCoreRowModel, useReactTable, type ColumnDef, type OnChangeFn, type RowSelectionState } from '@tanstack/react-table'
import { Badge } from '../../components/ui/badge'
import { Checkbox } from '../../components/ui/checkbox'
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table'
import { formatSignedWon } from '../../ds/format'
import { cn } from '../../lib/utils'
import type { TransactionResponse } from '../../types/transaction'
import { categoryText } from '../classification/labels'

const desktopColumn: Record<string, string> = {
  select: 'w-8',
  date: 'hidden w-28 whitespace-nowrap lg:table-cell',
  category: 'hidden lg:table-cell',
  type: 'hidden w-14 lg:table-cell',
  status: 'hidden w-32 lg:table-cell',
  amount: 'w-[34%] text-right lg:w-32',
}

function merchantText(transaction: TransactionResponse) {
  return transaction.merchant || '(거래처 없음)'
}

function transactionStatus(transaction: TransactionResponse) {
  return transaction.is_deleted ? '삭제됨' : transaction.is_edited ? '고침' : '원본'
}

function transactionAmount(transaction: TransactionResponse) {
  return transaction.currency.toUpperCase() === 'KRW' ? formatSignedWon(transaction.amount)
    : `${transaction.amount > 0 ? '+' : ''}${transaction.amount.toLocaleString('ko-KR')} ${transaction.currency}`
}

export function TransactionLedgerTable({
  rows, selection, onSelectionChange, onOpen, disabled,
}: {
  rows: TransactionResponse[]
  selection: RowSelectionState
  onSelectionChange: OnChangeFn<RowSelectionState>
  onOpen: (id: number, trigger?: HTMLElement) => void
  disabled: boolean
}) {
  const columns = useMemo<ColumnDef<TransactionResponse>[]>(() => [
    {
      id: 'select',
      header: ({ table }) => <Checkbox
        aria-label="페이지 전체 선택"
        checked={table.getIsAllPageRowsSelected() || (table.getIsSomePageRowsSelected() ? 'indeterminate' : false)}
        disabled={disabled || rows.length === 0}
        onCheckedChange={(value) => table.toggleAllPageRowsSelected(value === true)}
      />,
      cell: ({ row }) => <Checkbox aria-label={`${merchantText(row.original)} 선택`} checked={row.getIsSelected()} disabled={disabled} onClick={(event) => event.stopPropagation()} onCheckedChange={(value) => row.toggleSelected(value === true)} />,
    },
    { id: 'date', accessorKey: 'date', header: '날짜', cell: ({ row }) => <time className="tnum whitespace-nowrap" dateTime={row.original.date}>{row.original.date}</time> },
    {
      id: 'merchant',
      accessorKey: 'merchant',
      header: '거래처',
      cell: ({ row: { original: transaction } }) => (
        <>
          <button type="button" data-transaction-edit="" aria-label={`${merchantText(transaction)} ${transaction.date} 거래 고치기`} onClick={(event) => {
            event.stopPropagation()
            onOpen(transaction.id, event.currentTarget)
          }} className="block max-w-full rounded-sm text-left font-semibold [overflow-wrap:anywhere] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {merchantText(transaction)}
          </button>
          <p className="mt-0.5 text-xs text-muted-foreground [overflow-wrap:anywhere] lg:hidden">
            <time className="tnum whitespace-nowrap" dateTime={transaction.date}>{transaction.date}</time> · {transaction.type} · {categoryText(transaction.effective_category_major, transaction.effective_category_minor)} · {transactionStatus(transaction)}{transaction.one_off_event_id != null ? ' · 일회성' : ''}
          </p>
        </>
      ),
    },
    { id: 'category', header: '카테고리', cell: ({ row: { original: tx } }) => categoryText(tx.effective_category_major, tx.effective_category_minor) },
    { id: 'type', accessorKey: 'type', header: '유형' },
    {
      id: 'status', header: '상태', cell: ({ row: { original: tx } }) => (
        <span className="flex flex-wrap gap-1">
          <Badge variant={tx.is_deleted ? 'warn' : tx.is_edited ? 'accent' : 'outline'} className={cn(!tx.is_deleted && !tx.is_edited && 'text-text-muted')}>{transactionStatus(tx)}</Badge>
          {tx.one_off_event_id != null && <Badge variant="outline" className="border-transfer-border bg-transfer-bg text-transfer">일회성</Badge>}
        </span>
      ),
    },
    {
      id: 'amount', accessorKey: 'amount', header: '금액',
      cell: ({ row }) => <span className={cn('font-semibold [overflow-wrap:anywhere]', row.original.amount < 0 ? 'text-expense' : row.original.amount > 0 && 'text-income')}>{transactionAmount(row.original)}</span>,
    },
  ], [disabled, onOpen, rows.length])
  const table = useReactTable({
    data: rows,
    columns,
    getRowId: (row) => String(row.id),
    getCoreRowModel: getCoreRowModel(),
    state: { rowSelection: selection },
    onRowSelectionChange: onSelectionChange,
    manualSorting: true,
    manualPagination: true,
  })

  return (
    <Table>
      <TableCaption>거래 원장 목록</TableCaption>
      <TableHeader>
        {table.getHeaderGroups().map((group) => (
          <TableRow key={group.id}>
            {group.headers.map((header) => (
              <TableHead key={header.id} className={desktopColumn[header.column.id]}>{flexRender(header.column.columnDef.header, header.getContext())}</TableHead>
            ))}
          </TableRow>
        ))}
      </TableHeader>
      <TableBody>
        {table.getRowModel().rows.map((row) => (
          <TableRow key={row.id} data-state={row.getIsSelected() ? 'selected' : undefined}
            className="cursor-pointer hover:bg-secondary/60 data-[state=selected]:bg-bg-selected"
            onClick={(event) => onOpen(row.original.id, event.currentTarget.querySelector<HTMLButtonElement>('[data-transaction-edit]') ?? undefined)}>
            {row.getVisibleCells().map((cell) => (
              <TableCell key={cell.id}
                className={cn(desktopColumn[cell.column.id], cell.column.id === 'category' && '[overflow-wrap:anywhere]')}
                onClick={cell.column.id === 'select' ? (event) => event.stopPropagation() : undefined}>
                {flexRender(cell.column.columnDef.cell, cell.getContext())}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
