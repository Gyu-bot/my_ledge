import { Fragment, useMemo } from 'react'
import { flexRender, getCoreRowModel, useReactTable, type ColumnDef, type OnChangeFn, type Row, type RowSelectionState } from '@tanstack/react-table'
import { Badge } from '../../components/ui/badge'
import { Checkbox } from '../../components/ui/checkbox'
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table'
import { categoryIcon } from '../../ds/categoryIcon'
import { formatSignedWon } from '../../ds/format'
import { Gap, IconCircle } from '../../ds/layout'
import { cn } from '../../lib/utils'
import type { TransactionListSummary, TransactionResponse } from '../../types/transaction'
import { formatDateKo } from '../analysis/periods'
import { categoryText } from '../classification/labels'

const columnClass: Record<string, string> = {
  select: 'w-9 pl-3.5 pr-0 sm:pl-[18px] sm:pr-0',
  category: 'hidden w-[20%] lg:table-cell',
  method: 'hidden w-[18%] text-muted-foreground lg:table-cell',
  amount: 'w-[38%] pr-3.5 text-right sm:w-36 sm:pr-[18px]',
}
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토']

function merchantText(transaction: TransactionResponse) {
  return transaction.merchant || '(거래처 없음)'
}

function transactionAmount(transaction: TransactionResponse) {
  return transaction.currency.toUpperCase() === 'KRW' ? formatSignedWon(transaction.amount)
    : `${transaction.amount > 0 ? '+' : ''}${transaction.amount.toLocaleString('ko-KR')} ${transaction.currency}`
}

function dayText(date: string) {
  const [year, month, day] = date.split('-').map(Number)
  return `${formatDateKo(date)} ${WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]}요일`
}

function isUncategorized(transaction: TransactionResponse) {
  return !transaction.effective_category_major || transaction.effective_category_major === '미분류'
}

/** 하루 머리줄. 합계는 서버가 계산한 하루 전체 값이라 다른 페이지로 넘어간 거래도 들어 있다. */
function DayRow({ date, shown, total }: { date: string; shown: number; total?: TransactionListSummary['day_totals'][number] }) {
  return (
    <tr className="border-y border-ui-border bg-bg-side text-label text-muted-foreground">
      <th scope="rowgroup" colSpan={2} className="py-[7px] pl-3.5 text-left align-top font-semibold sm:pl-[18px]"><time dateTime={date}>{dayText(date)}</time></th>
      {/* 좁은 화면에서 숨는 두 열의 자리 */}
      <td colSpan={2} className="hidden lg:table-cell" />
      <td className="tnum py-[7px] pr-3.5 align-top sm:pr-[18px]">
        {total ? (
          <div className="flex flex-col items-end whitespace-nowrap font-medium sm:flex-row sm:justify-end sm:gap-x-3">
            {total.transaction_count > shown ? <span className="font-normal">하루 {total.transaction_count}건 중 {shown}건</span> : null}
            {total.income !== 0 ? <span>수입 {formatSignedWon(total.income)}</span> : null}
            {total.expense_net !== 0 ? <span>지출 {formatSignedWon(-total.expense_net)}</span> : null}
          </div>
        ) : null}
      </td>
    </tr>
  )
}

export function TransactionLedgerTable({
  rows, selection, onSelectionChange, onOpen, disabled, dayTotals, groupByDay,
}: {
  rows: TransactionResponse[]
  selection: RowSelectionState
  onSelectionChange: OnChangeFn<RowSelectionState>
  onOpen: (id: number, trigger?: HTMLElement) => void
  disabled: boolean
  dayTotals?: TransactionListSummary['day_totals']
  /** 날짜순일 때만 날짜별로 묶는다. */
  groupByDay: boolean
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
    {
      id: 'merchant',
      accessorKey: 'merchant',
      header: '거래처',
      cell: ({ row: { original: tx } }) => {
        const narrowOnly = [categoryText(tx.effective_category_major, tx.effective_category_minor), tx.payment_method].filter(Boolean).join(', ')
        const always = [
          groupByDay ? null : <time key="date" className="tnum whitespace-nowrap" dateTime={tx.date}>{tx.date}</time>,
          (tx.type_user !== null || (tx.type !== '지출' && tx.type !== tx.effective_category_major)) ? <span key="type">{tx.type}</span> : null,
          tx.type_user !== null ? <span key="type-original">원본 유형 {tx.type_original}</span> : null,
          tx.memo ? <span key="memo">{tx.memo}</span> : null,
        ].filter((part) => part !== null)
        return (
          <div className="flex min-w-0 items-center gap-3">
            <IconCircle icon={categoryIcon(tx.effective_category_major)} className="hidden size-8 sm:grid [&_svg]:size-[15px]" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                <button type="button" data-transaction-edit="" aria-label={`${merchantText(tx)} ${tx.date} 거래 고치기`} onClick={(event) => {
                  event.stopPropagation()
                  onOpen(tx.id, event.currentTarget)
                }} className="max-w-full rounded-sm text-left text-label font-semibold [overflow-wrap:anywhere] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  {merchantText(tx)}
                </button>
                {tx.is_deleted ? <Badge variant="warn">삭제됨</Badge> : null}
                {tx.is_edited ? <Badge>고침</Badge> : null}
                {tx.one_off_event_id != null ? <Badge title={tx.one_off_event_name ?? undefined}>일회성</Badge> : null}
              </div>
              <p className="text-caption text-muted-foreground [overflow-wrap:anywhere]">
                <span className={cn('lg:hidden', isUncategorized(tx) && 'text-warn')}>{isUncategorized(tx) ? '! ' : ''}{narrowOnly}</span>
                {always.map((part, index) => <Fragment key={part.key}>{<span className={cn(index === 0 && 'lg:hidden')}><Gap /></span>}{part}</Fragment>)}
              </p>
            </div>
          </div>
        )
      },
    },
    {
      id: 'category', header: '분류', cell: ({ row: { original: tx } }) => (
        <Badge variant={isUncategorized(tx) ? 'warn' : 'default'} className={cn('max-w-full whitespace-normal', !isUncategorized(tx) && 'text-caption')}>
          {isUncategorized(tx) ? '! 미분류' : categoryText(tx.effective_category_major, tx.effective_category_minor)}
        </Badge>
      ),
    },
    { id: 'method', header: '결제수단', cell: ({ row }) => row.original.payment_method ?? '—' },
    {
      id: 'amount', accessorKey: 'amount', header: '금액',
      cell: ({ row }) => <span className={cn('font-semibold [overflow-wrap:anywhere]', row.original.amount > 0 && 'text-income', row.original.is_deleted && 'line-through')}>{transactionAmount(row.original)}</span>,
    },
  ], [disabled, groupByDay, onOpen, rows.length])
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

  const groups: Array<{ key: string; rows: Array<Row<TransactionResponse>> }> = []
  for (const row of table.getRowModel().rows) {
    const key = groupByDay ? row.original.date : 'all'
    const current = groups[groups.length - 1]
    if (current?.key === key) current.rows.push(row)
    else groups.push({ key, rows: [row] })
  }

  return (
    <Table className="text-label">
      <TableCaption>거래 원장 목록</TableCaption>
      <TableHeader>
        {table.getHeaderGroups().map((group) => (
          <TableRow key={group.id}>
            {group.headers.map((header) => (
              <TableHead key={header.id} className={columnClass[header.column.id]}>{flexRender(header.column.columnDef.header, header.getContext())}</TableHead>
            ))}
          </TableRow>
        ))}
      </TableHeader>
      {groups.map((group) => (
        <TableBody key={group.key}>
          {groupByDay ? <DayRow date={group.key} shown={group.rows.length} total={dayTotals?.find((day) => day.date === group.key)} /> : null}
          {group.rows.map((row) => (
            <TableRow key={row.id} data-state={row.getIsSelected() ? 'selected' : undefined}
              className="cursor-pointer hover:bg-bg-hover data-[state=selected]:bg-bg-selected"
              onClick={(event) => onOpen(row.original.id, event.currentTarget.querySelector<HTMLButtonElement>('[data-transaction-edit]') ?? undefined)}>
              {row.getVisibleCells().map((cell) => (
                <TableCell key={cell.id}
                  className={cn('py-[9px]', columnClass[cell.column.id])}
                  onClick={cell.column.id === 'select' ? (event) => event.stopPropagation() : undefined}>
                  {flexRender(cell.column.columnDef.cell, cell.getContext())}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      ))}
    </Table>
  )
}
