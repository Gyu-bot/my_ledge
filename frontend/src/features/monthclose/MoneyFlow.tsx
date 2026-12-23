import type { ReactNode } from 'react'
import { Layer, Sankey } from 'recharts'
import { ChartContainer } from '../../components/ui/chart'
import { InfoTooltip } from '../../components/ui/info-tooltip'
import { SegmentedControl } from '../../ds/SegmentedControl'
import { formatNetWon, formatSignedWon, formatWon, formatWonCompact } from '../../ds/format'
import { Notice, Panel, Section } from '../../ds/layout'
import { useMonthlyFlowComparison } from '../../hooks/useMetrics'
import { useMediaQuery } from '../../hooks/useMediaQuery'
import { useViewParam } from '../../hooks/useViewParam'
import type { MonthlyFlowMonth } from '../../types/metrics'
import type { ReadPeriodState } from '../../types/readSurface'
import { BasisNote } from '../analysis/ComparisonBasis'
import { MonthCoverageLabel } from '../analysis/MonthCoverageLabel'
import type { FlowMeasureKey } from '../analysis/flowMeasures'
import { formatPeriodKo } from '../analysis/periods'
import { sharePct } from '../analysis/text'
import { FlowTable } from './FlowTable'

type Group = 'committed' | 'adHoc' | 'residual'
interface FlowNode { name: string; role: 'in' | 'mid' | 'end'; amount: number; color: string; measure?: FlowMeasureKey }
interface FlowEdge { source: number; target: number; value: number }

const GROUPS: Record<Group, { name: string; color: string; measure?: FlowMeasureKey }> = {
  committed: { name: '약정', color: 'var(--ds-flow-committed)', measure: 'committed_total' },
  adHoc: { name: '그때그때', color: 'var(--ds-flow-adjustable)' },
  residual: { name: '남은 돈', color: 'var(--ds-flow-residual)', measure: 'residual' },
}
const ENDS = [
  { key: 'committed_loan_total', name: '대출', group: 'committed', color: 'var(--ds-flow-committed)' },
  { key: 'committed_installment_total', name: '할부', group: 'committed', color: 'var(--ds-flow-committed)' },
  { key: 'committed_recurring_total', name: '정기 지급', group: 'committed', color: 'var(--ds-flow-committed)' },
  { key: 'ad_hoc_protected_total', name: '보호', group: 'adHoc', color: 'var(--ds-flow-protected)' },
  { key: 'ad_hoc_adjustable_total', name: '조정 가능', group: 'adHoc', color: 'var(--ds-flow-adjustable)' },
  { key: 'undecided_total', name: '미정', group: 'adHoc', color: 'var(--ds-flow-undecided)' },
  { key: 'residual', name: '남은 돈', group: 'residual', color: 'var(--ds-flow-residual)' },
] as const satisfies ReadonlyArray<{ key: FlowMeasureKey; name: string; group: Group; color: string }>

function flowData(month: MonthlyFlowMonth, withGroups: boolean) {
  const ends = ENDS.map((end) => ({ ...end, amount: month[end.key] })).filter((end) => end.amount > 0)
  const nodes: FlowNode[] = [{ name: '들어온 돈', role: 'in', amount: month.income_total, color: 'var(--ds-chart-out)', measure: 'income_total' }]
  const links: FlowEdge[] = []
  const groupIndex = new Map<Group, number>()
  if (withGroups) {
    for (const group of ['committed', 'adHoc', 'residual'] as const) {
      const amount = ends.filter((end) => end.group === group).reduce((sum, end) => sum + end.amount, 0)
      if (amount <= 0) continue
      groupIndex.set(group, nodes.length)
      links.push({ source: 0, target: nodes.length, value: amount })
      nodes.push({ ...GROUPS[group], role: 'mid', amount })
    }
  }
  for (const end of ends) {
    links.push({ source: groupIndex.get(end.group) ?? 0, target: nodes.length, value: end.amount })
    nodes.push({ name: end.name, role: 'end', amount: end.amount, color: end.color, measure: end.key })
  }
  return { nodes, links }
}

function FlowPicture({ month, open, onToggle }: { month: MonthlyFlowMonth; open: FlowMeasureKey | null; onToggle: (measure: FlowMeasureKey) => void }) {
  const wide = useMediaQuery('(min-width: 711px)', true)
  const right = wide ? 236 : 152
  const data = flowData(month, wide)
  const income = month.income_total
  const shortage = month.residual < 0 ? -month.residual : 0
  const choose = (node: FlowNode) => (node.measure ? { className: 'cursor-pointer', onClick: () => onToggle(node.measure as FlowMeasureKey) } : {})
  return (
    <ChartContainer config={{}} className="h-[390px]">
      <Sankey
        data={data} nodeWidth={10} nodePadding={wide ? 24 : 22} sort={false} margin={{ top: 10, bottom: 14, left: 0, right }}
        link={({ sourceX, targetX, sourceY, targetY, sourceControlX, targetControlX, linkWidth, index }) => {
          const target = data.nodes[data.links[index].target]
          const selected = target.measure != null && target.measure === open
          return (
            <path
              d={`M${sourceX},${sourceY}C${sourceControlX},${sourceY} ${targetControlX},${targetY} ${targetX},${targetY}`}
              fill="none" stroke={target.color} strokeWidth={Math.max(linkWidth, 1)} strokeOpacity={selected ? 0.42 : 0.18} {...choose(target)}
            ><title>{`${target.name} ${formatWon(target.amount)}`}</title></path>
          )
        }}
        node={({ x, y, width, height, index }) => {
          const node = data.nodes[index]
          const size = Math.max(height, 1)
          const middle = y + size / 2
          if (node.role === 'in') {
            const own = shortage > 0 ? size * income / (income + shortage) : size
            return (
              <Layer {...choose(node)}>
                <rect x={x} y={y} width={width} height={own} fill={node.color} />
                <text x={x + width + 10} y={y + 17} className="fill-foreground text-caption font-semibold">들어온 돈</text>
                <text x={x + width + 10} y={y + 34} className="tnum fill-muted-foreground text-caption">{formatWonCompact(income)}</text>
                {shortage > 0 ? <>
                  <defs><pattern id="flow-shortage" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="var(--ds-warn-bg)" /><rect width="3" height="6" fill="var(--ds-warn-fg)" /></pattern></defs>
                  <rect x={x} y={y + own + 2} width={width} height={Math.max(size - own - 2, 2)} fill="url(#flow-shortage)" />
                  <text x={x + width + 10} y={y + own + 16} className="tnum fill-warn text-caption font-semibold">! {formatWonCompact(shortage)} 더 씀</text>
                </> : null}
              </Layer>
            )
          }
          if (node.role === 'mid') {
            return (
              <Layer {...choose(node)}>
                <rect x={x} y={y} width={width} height={size} fill={node.color} />
                <text x={x - 10} y={middle - 2} textAnchor="end" className="fill-foreground text-caption font-semibold">{node.name}</text>
                <text x={x - 10} y={middle + 14} textAnchor="end" className="tnum fill-muted-foreground text-caption">{formatWonCompact(node.amount)}</text>
              </Layer>
            )
          }
          const selected = node.measure === open
          return (
            <Layer {...choose(node)}>
              {selected ? <rect x={x + width + 4} y={middle - 14} width={right - 4} height={28} rx={7} fill="var(--ds-accent-bg)" /> : null}
              <rect x={x} y={y} width={width} height={size} fill={node.color} />
              <rect x={x + width} y={middle - 14} width={right} height={28} fill="transparent" />
              <text x={x + width + 12} y={middle + 5} className="fill-foreground text-label">{node.name}</text>
              {wide ? <text x={x + width + 134} y={middle + 5} textAnchor="end" className="tnum fill-muted-foreground text-caption">{sharePct(node.amount / income)}</text> : null}
              <text x={x + width + right - 4} y={middle + 5} textAnchor="end" className="tnum fill-foreground text-label font-semibold">{formatWon(node.amount)}</text>
            </Layer>
          )
        }}
      />
    </ChartContainer>
  )
}

function ComparisonSentence({ period }: { period: string }) {
  const comparison = useMonthlyFlowComparison(period, 'median_of_recent_closed_months')
  const change = comparison.data?.measures.find((measure) => measure.key === 'residual')?.change_amount
  if (!comparison.data || change == null) return null
  return (
    <div className="tnum flex items-center gap-1 text-caption text-muted-foreground">
      <span>{change === 0 ? '남은 돈이 최근 6개월 중앙값과 같습니다.' : `최근 6개월 중앙값과 비교하면 남은 돈이 ${formatWon(change)} ${change > 0 ? '많습니다' : '적습니다'}.`}</span>
      <InfoTooltip label="최근 6개월 중앙값" content={<BasisNote basis={comparison.data.comparison} />} />
    </div>
  )
}

const VIEWS = [{ value: 'picture', label: '그림' }, { value: 'lines', label: '모든 줄' }] as const

/** 한 달의 돈이 어디로 갔는지. 그림과 모든 줄을 가진 흐름표가 같은 금액·같은 근거를 연다. */
export function MoneyFlow({ month, coverage, open, onToggle, drilldown }: {
  month: MonthlyFlowMonth
  coverage: ReadPeriodState | undefined
  open: FlowMeasureKey | null
  onToggle: (measure: FlowMeasureKey) => void
  drilldown: ReactNode
}) {
  const [view, setView] = useViewParam('flow', ['picture', 'lines'] as const, 'picture')
  const refund = ENDS.some((end) => end.key !== 'residual' && month[end.key] < 0)
  const reason = month.income_total <= 0 ? '들어온 돈이 없어 그림 대신 모든 줄을 보입니다.'
    : refund ? '돌려받은 돈이 더 많은 줄이 있어 그림 대신 모든 줄을 보입니다.' : null
  const summary = `${formatPeriodKo(month.period)} 들어온 돈 ${formatWon(month.income_total)}, 약정 ${formatNetWon(month.committed_total)}, 그때그때 쓴 돈 ${formatNetWon(month.ad_hoc_protected_total + month.ad_hoc_adjustable_total + month.undecided_total)}, 남은 돈 ${formatSignedWon(month.residual)}.`
  return (
    <Section
      title={`${Number(month.period.slice(5))}월 돈의 흐름`}
      description={<>항목을 누르면 계산 근거와 거래가 열립니다.<MonthCoverageLabel month={coverage} /></>}
      action={<>
        <ComparisonSentence period={month.period} />
        {reason ? null : <SegmentedControl ariaLabel="흐름 보기 방식" options={VIEWS} value={view} onChange={setView} />}
      </>}
    >
      {reason ? <Notice tone="plain">{reason}</Notice> : null}
      {view === 'picture' && !reason ? <>
        <Panel className="p-4 md:p-5">
          <p className="sr-only">{summary} 줄마다 보려면 모든 줄을 고르세요.</p>
          <FlowPicture month={month} open={open} onToggle={onToggle} />
        </Panel>
        {drilldown}
      </> : (
        <Panel className="px-3 py-2 md:px-5 md:py-4">
          <FlowTable month={month} caption={`${month.period} 월 흐름표`} openMeasure={open} onToggle={onToggle} drilldown={drilldown} />
        </Panel>
      )}
    </Section>
  )
}
