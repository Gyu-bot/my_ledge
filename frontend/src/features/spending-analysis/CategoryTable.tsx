import { useMemo, useState } from 'react'
import { flexRender, getCoreRowModel, getSortedRowModel, useReactTable, type ColumnDef, type SortingState } from '@tanstack/react-table'
import { Button } from '../../components/ui/button'
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table'
import { categoryLabel, percent, signedWon, won } from './analysisModel'
import type { CategorySeries } from './CategoryCharts'

export interface CategoryRow extends CategorySeries {
  amount: number | null
  share: number | null
  medianDelta: number | null
  previousDelta: number | null
}

function Sparkline({ amounts }: { amounts: CategorySeries['amounts'] }) {
  const values = amounts.flatMap((amount) => amount == null ? [] : [amount])
  if (!values.length) return <span aria-label="관측 없음">—</span>
  const low = Math.min(0, ...values)
  const high = Math.max(1, ...values)
  const points = amounts.map((amount, index) => amount == null ? null : [4 + index * 12, 20 - (amount - low) / (high - low) * 16] as const)
  return <svg viewBox="0 0 68 24" role="img" aria-label={amounts.map(won).join(', ')} className="h-6 w-full max-w-20">
    {points.map((point, index) => {
      const previous = points[index - 1]
      return point && <g key={index}>
        {previous && <line x1={previous[0]} y1={previous[1]} x2={point[0]} y2={point[1]} stroke="var(--ds-chart-2)" strokeWidth={1.5} />}
        <circle cx={point[0]} cy={point[1]} r={1.5} fill="var(--ds-chart-2)" />
      </g>
    })}
  </svg>
}

const delta = (amount: number | null) => amount == null ? '—' : signedWon(amount)

export function CategoryTable({ rows, selected, onSelect }: { rows: CategoryRow[]; selected: string | null; onSelect: (category: string, trigger: HTMLButtonElement) => void }) {
  const [sorting, setSorting] = useState<SortingState>([])
  const columns = useMemo<ColumnDef<CategoryRow>[]>(() => [
    { accessorKey: 'category', header: '카테고리', cell: ({ row }) => {
      const key = row.original.category
      return <Button variant="ghost" size="sm" className="h-auto min-h-8 w-full justify-start break-all px-0 text-left text-xs leading-tight text-transfer sm:text-sm"
        aria-expanded={selected === key} onClick={(event) => onSelect(key, event.currentTarget)}>{categoryLabel(key)}</Button>
    } },
    { accessorKey: 'share', header: '비중', cell: ({ row }) => percent(row.original.share) },
    { accessorKey: 'amount', header: '선택월 금액', cell: ({ row }) => row.original.amount == null ? '—' : won(row.original.amount) },
    { id: 'trend', header: '6개월 추이', enableSorting: false, cell: ({ row }) => <Sparkline amounts={row.original.amounts} /> },
    { accessorKey: 'medianDelta', header: '6개월 기준比', cell: ({ row }) => delta(row.original.medianDelta) },
    { accessorKey: 'previousDelta', header: '전달比', cell: ({ row }) => delta(row.original.previousDelta) },
  ], [selected, onSelect])
  const table = useReactTable({ data: rows, columns, getRowId: (row) => row.category, state: { sorting }, onSortingChange: setSorting, getCoreRowModel: getCoreRowModel(), getSortedRowModel: getSortedRowModel() })
  return <div className="overflow-x-auto">
    <Table className="min-w-[35rem]">
      <TableCaption>카테고리 비교</TableCaption>
      <colgroup><col className="w-[19%]" /><col className="w-[11%]" /><col className="w-[19%]" /><col className="w-[15%]" /><col className="w-[19%]" /><col className="w-[17%]" /></colgroup>
      <TableHeader>{table.getHeaderGroups().map((group) => <TableRow key={group.id}>{group.headers.map((header) => {
        const sort = header.column.getIsSorted()
        return <TableHead key={header.id} className="whitespace-nowrap" aria-sort={sort === 'asc' ? 'ascending' : sort === 'desc' ? 'descending' : 'none'}>
          {header.column.getCanSort() ? <button type="button" onClick={header.column.getToggleSortingHandler()} className="inline-flex items-center gap-0.5 whitespace-nowrap rounded text-left focus-visible:ring-2 focus-visible:ring-ring">
            {flexRender(header.column.columnDef.header, header.getContext())}<span aria-hidden="true">{sort === 'asc' ? '↑' : sort === 'desc' ? '↓' : '↕'}</span>
          </button> : flexRender(header.column.columnDef.header, header.getContext())}
        </TableHead>
      })}</TableRow>)}</TableHeader>
      <TableBody>{table.getRowModel().rows.map((row) => <TableRow key={row.id} data-selected={selected === row.original.category} className="data-[selected=true]:bg-bg-selected">{row.getVisibleCells().map((cell) => (
        <TableCell key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</TableCell>
      ))}</TableRow>)}</TableBody>
    </Table>
  </div>
}
