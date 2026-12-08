import type { ReactNode } from 'react'
import { Button } from '../../components/ui/button'
import { Skeleton } from '../../components/ui/skeleton'
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table'
import { loadErrorMessage } from '../analysis/text'
import { cn } from '../../lib/utils'
import { signedWon, won } from './analysisModel'

export function QueryMessage({ loading, error, retry }: { loading?: boolean; error?: unknown; retry: () => void }) {
  if (loading) return <div role="status" aria-label="불러오는 중"><Skeleton className="h-20 w-full" /></div>
  if (error) return <div role="alert" className="space-y-2 text-sm text-warn"><p>{loadErrorMessage(error)}</p><Button size="sm" variant="outline" onClick={retry}>다시 시도</Button></div>
  return null
}

export function DataTable({ label, headers, rows, collapsed = false }: { label: string; headers: string[]; rows: { key: string; cells: ReactNode[] }[]; collapsed?: boolean }) {
  const table = <Table>
    <TableCaption>{label}</TableCaption>
    <TableHeader><TableRow>{headers.map((header) => <TableHead key={header}>{header}</TableHead>)}</TableRow></TableHeader>
    <TableBody>{rows.map(({ key, cells }) => <TableRow key={key}>{cells.map((cell, index) => <TableCell key={index}>{cell}</TableCell>)}</TableRow>)}</TableBody>
  </Table>
  return collapsed ? <details className="mt-3 rounded-md border border-ui-border p-2">
    <summary className="cursor-pointer text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{label} · 표로 보기</summary>
    {table}
  </details> : table
}

export function TogglePair<T extends string>({ label, options, value, onChange, disabled }: {
  label: string
  options: readonly (readonly [T, string])[]
  value: T
  onChange: (value: T) => void
  disabled?: boolean
}) {
  return <div role="group" aria-label={label} className="mb-3 flex flex-wrap gap-1.5">{options.map(([key, text]) =>
    <Button key={key} size="sm" variant={key === value ? 'default' : 'outline'} aria-pressed={key === value} disabled={disabled && key !== value} onClick={() => onChange(key)}>{text}</Button>
  )}</div>
}

export function SignedBars({ items, className, polarity = 'spend' }: { items: { id: string; name: string; amount: number; color?: string; signed?: boolean }[]; className?: string; polarity?: 'spend' | 'cashflow' }) {
  const max = Math.max(1, ...items.map((item) => Math.abs(item.amount)))
  const diverging = items.some((item) => item.amount < 0)
  return <ul className={cn('space-y-2', className)}>{items.map(({ id, name, amount, signed, color }) => {
    const positiveColor = polarity === 'spend' ? 'var(--ds-chart-expense)' : 'var(--ds-chart-income)'
    const negativeColor = polarity === 'spend' ? 'var(--ds-chart-income)' : 'var(--ds-chart-expense)'
    return <li key={id} className="space-y-1">
    <div className="flex flex-wrap justify-between gap-x-2 text-sm"><span className="min-w-0 break-words">{name}</span><span className="tabular-nums">{signed ? signedWon(amount) : won(amount)}</span></div>
    <div className="relative h-2 rounded bg-muted" aria-hidden="true">
      {diverging && <div className="absolute inset-y-0 left-1/2 border-l border-input" />}
      <div className="absolute inset-y-0 rounded" style={{
        background: color ?? (amount < 0 ? negativeColor : positiveColor),
        width: `${Math.abs(amount) / max * (diverging ? 50 : 100)}%`,
        ...(amount < 0 ? { right: '50%' } : { left: diverging ? '50%' : '0' }),
      }} />
    </div>
  </li>
  })}</ul>
}
