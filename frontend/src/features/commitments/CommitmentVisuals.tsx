import { Bar, BarChart, ReferenceLine, XAxis, YAxis } from 'recharts'
import { TitledCard } from '../../components/ui/card'
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '../../components/ui/chart'
import { formatNetWon, formatSignedWon } from '../../ds/format'
import type { CommitmentItem, CommitmentItemKind } from '../../types/readSurface'
import { formatDateKo } from '../analysis/periods'

const config = {
  loan: { label: '대출', color: 'var(--ds-accent-fg)' },
  installment: { label: '할부', color: 'var(--ds-transfer-fg)' },
  recurring: { label: '정기 결제', color: 'var(--ds-income-fg)' },
} satisfies ChartConfig

const kinds: CommitmentItemKind[] = ['loan', 'installment', 'recurring']

export function MonthlyBurdenBreakdown({ items, total }: { items: CommitmentItem[]; total: number | undefined }) {
  const sums: Record<CommitmentItemKind, number | null> = { loan: null, installment: null, recurring: null }
  const missing = { loan: 0, installment: 0, recurring: 0 }
  for (const item of items) {
    if (item.lifecycle !== 'active') continue
    if (item.monthly_burden == null) missing[item.kind]++
    else sums[item.kind] = (sums[item.kind] ?? 0) + item.monthly_burden
  }
  const hasBar = kinds.some((kind) => sums[kind] != null && sums[kind] !== 0)
  return (
    <TitledCard title="월 약정 부담" description="기록된 진행 중 약정 기준 · 월 금액이 기록되지 않은 약정은 합계에서 제외합니다.">
      <p className="tnum text-kpi font-semibold">{total == null || kinds.every((kind) => sums[kind] == null) ? '기록 없음' : formatNetWon(total)}</p>
      {hasBar && <ChartContainer config={config} className="h-10">
        <BarChart data={[{ ...sums, basis: '기록된 월 부담' }]} layout="vertical" stackOffset="sign" accessibilityLayer={false} margin={{ top: 1, bottom: 1 }}>
          <XAxis type="number" hide />
          <YAxis type="category" dataKey="basis" hide />
          <ReferenceLine x={0} stroke="var(--ds-border-default)" />
          <ChartTooltip content={<ChartTooltipContent formatValue={(value) => formatSignedWon(value)} />} />
          {kinds.map((kind) => <Bar key={kind} dataKey={kind} stackId="burden" fill={`var(--color-${kind})`} isAnimationActive={false} />)}
        </BarChart>
      </ChartContainer>}
      <dl aria-label="기록된 월 부담 구성" className="mt-2 grid gap-2 sm:grid-cols-3">
        {kinds.map((kind) => (
          <div key={kind} className="min-w-0 rounded-md bg-muted px-2.5 py-2">
            <dt className="flex items-center gap-2 text-caption text-muted-foreground"><span aria-hidden="true" className="size-2 rounded-sm" style={{ background: config[kind].color }} />{config[kind].label}</dt>
            <dd className="tnum break-words text-sm font-semibold">{sums[kind] == null ? '기록 없음' : formatNetWon(sums[kind])}</dd>
            {missing[kind] > 0 && <dd className="text-caption text-muted-foreground">월 금액 미기록 {missing[kind]}개</dd>}
          </div>
        ))}
      </dl>
    </TitledCard>
  )
}

export function InstallmentRoadmap({ items }: { items: CommitmentItem[] }) {
  const installments = items
    .filter((item) => item.kind === 'installment' && item.lifecycle === 'active')
    .sort((a, b) => {
      if (a.end_date && b.end_date) return a.end_date.localeCompare(b.end_date)
      return Number(b.end_date != null) - Number(a.end_date != null)
    })
  return (
    <TitledCard title="할부 진행 로드맵" description="기록된 마지막 회차 예정일 순 · 전체 회차와 남은 회차 기준">
      {installments.length === 0 ? <p className="text-caption text-muted-foreground">기록된 진행 중 할부가 없습니다.</p> : (
        <ol aria-label="할부 진행 로드맵" className="divide-y divide-ui-border">
          {installments.map((item) => {
            const { total_count: total, remaining_count: remaining } = item
            const progress = total != null && total > 0 && remaining != null && remaining >= 0 && remaining <= total
              ? Math.round((total - remaining) / total * 100) : null
            return (
              <li key={item.commitment_key} className="grid min-w-0 gap-x-4 gap-y-1 py-2 first:pt-0 sm:grid-cols-2">
                <div className="min-w-0">
                  <p className="break-words text-label font-medium">{item.name}</p>
                  <p className="tnum text-caption text-muted-foreground">마지막 회차 예정일 {item.end_date ? formatDateKo(item.end_date) : '기록 없음'}</p>
                </div>
                <div>
                  <p className="tnum text-caption text-muted-foreground">남은 {remaining == null ? '회차 기록 없음' : `${remaining}회`} / 전체 {total == null ? '회차 기록 없음' : `${total}회`}</p>
                  {progress == null ? <p className="text-caption text-muted-foreground">진행률 계산 보류</p> : <>
                    <p className="tnum text-caption">기록 기준 진행률 {progress}%</p>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true"><div className="h-full rounded-full bg-primary" style={{ width: `${progress}%` }} /></div>
                  </>}
                </div>
              </li>
            )
          })}
        </ol>
      )}
    </TitledCard>
  )
}
