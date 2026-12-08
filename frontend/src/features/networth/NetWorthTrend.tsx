import { CartesianGrid, Line, LineChart, ReferenceLine, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '../../components/ui/chart'
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table'
import { EM_DASH, formatNetWon } from '../../ds/format'

const config = { value: { label: '순자산', color: 'var(--ds-accent-fg)' } } satisfies ChartConfig

export function NetWorthTrend({ points }: { points: Array<{ date: string; value: number | null }> }) {
  return (
    <>
      <ChartContainer config={config} className="h-60">
        <LineChart data={points} margin={{ top: 10, left: 4, right: 12 }} accessibilityLayer={false}>
          <CartesianGrid vertical={false} stroke="var(--ds-border-subtle)" />
          <XAxis dataKey="date" padding={{ left: 10, right: 10 }} minTickGap={22} tickFormatter={(value: string) => value.slice(2)} />
          <YAxis width={72} tickFormatter={(value: number) => formatNetWon(value, { compact: true })} />
          <ReferenceLine y={0} stroke="var(--ds-border-default)" />
          <ChartTooltip content={<ChartTooltipContent formatValue={(value) => formatNetWon(value)} />} />
          <Line type="linear" dataKey="value" stroke="var(--color-value)" strokeWidth={2} dot={{ r: 2 }} isAnimationActive={false} />
        </LineChart>
      </ChartContainer>
      <details className="mt-2 rounded-md border border-ui-border p-2">
        <summary className="cursor-pointer text-caption font-medium">스냅샷별 순자산 금액 보기</summary>
        <Table>
          <TableCaption>스냅샷 순자산 추이</TableCaption>
          <TableHeader><TableRow><TableHead>스냅샷 날짜</TableHead><TableHead className="text-right">순자산</TableHead></TableRow></TableHeader>
          <TableBody>
            {points.map((point) => <TableRow key={point.date}><TableCell>{point.date}</TableCell><TableCell className="text-right">{point.value == null ? EM_DASH : formatNetWon(point.value)}</TableCell></TableRow>)}
          </TableBody>
        </Table>
      </details>
    </>
  )
}
