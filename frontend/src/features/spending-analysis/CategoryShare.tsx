import { useState } from 'react'
import { Bar, BarChart, Cell, LabelList, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartTooltip } from '../../components/ui/chart'
import { Button } from '../../components/ui/button'
import { Panel, Section } from '../../ds/layout'
import { ChartSkeleton } from '../../ds/Skeleton'
import { useMediaQuery } from '../../hooks/useMediaQuery'
import { DataTable } from './AnalysisPrimitives'
import type { CategoryRow } from './CategoryRows'
import { categoryLabel, percent, won } from './analysisModel'

const SHOWN = 12
const ROW_HEIGHT = 30

interface ShareRow { category: string; name: string; amount: number; share: number | null; length: number }

const valueText = (row: ShareRow) => `${row.share == null ? '' : `${percent(row.share)}, `}${won(row.amount)}`

function ShareTip({ active, payload }: { active?: boolean; payload?: ReadonlyArray<{ payload?: ShareRow }> }) {
  const row = payload?.[0]?.payload
  if (!active || !row) return null
  return <div className="tnum rounded-md bg-foreground px-2.5 py-1.5 text-caption text-background"><p className="font-semibold">{row.name}</p><p>{valueText(row)}</p></div>
}

/** 고른 달에 나간 돈의 카테고리별 비중. 큰 것부터 한 눈금에 놓고, 막대를 누르면 아래 목록의 그 카테고리가 열린다. */
export function CategoryShare({ rows, colors, when, loading, onSelect }: {
  rows: CategoryRow[]
  colors: Map<string, string>
  /** 어느 달, 며칠까지의 기록인지 */
  when: string
  loading: boolean
  onSelect: (category: string) => void
}) {
  const wide = useMediaQuery('(min-width: 560px)', true)
  const [all, setAll] = useState(false)
  if (loading) return <Section title="카테고리별 비중"><Panel className="p-4 md:p-5"><ChartSkeleton height={320} /></Panel></Section>
  const listed: ShareRow[] = rows.flatMap((row) => row.amount ? [{ category: row.category, name: categoryLabel(row.category), amount: row.amount, share: row.share, length: Math.max(0, row.amount) }] : []).sort((a, b) => b.amount - a.amount)
  if (listed.length === 0) return null
  const shown = all ? listed : listed.slice(0, SHOWN)
  const nameOf = (category: string) => {
    const name = categoryLabel(category)
    const limit = wide ? 10 : 7
    return name.length > limit ? `${name.slice(0, limit)}…` : name
  }
  return <Section title="카테고리별 비중" description={`${when} 나간 돈`} help="막대 길이는 가장 큰 카테고리를 기준으로 합니다. 막대를 누르면 아래 목록에서 그 카테고리의 거래처와 거래가 열립니다.">
    <Panel className="flex flex-col gap-3.5 p-4 md:p-5">
      <p className="sr-only">가장 큰 카테고리는 {listed[0].name}, {valueText(listed[0])}입니다. 카테고리마다의 금액은 표에 있습니다.</p>
      <div style={{ height: shown.length * ROW_HEIGHT }}>
        <ChartContainer config={{}} className="h-full">
          <BarChart layout="vertical" data={shown} accessibilityLayer={false} margin={{ top: 0, right: wide ? 148 : listed[0].share == null ? 112 : 60, bottom: 0, left: 0 }}>
            <XAxis type="number" hide domain={[0, Math.max(1, listed[0].amount)]} />
            <YAxis type="category" dataKey="category" interval={0} width={wide ? 132 : 88} axisLine={false} tickLine={false} tick={({ y, payload }: { y: number | string; payload: { value: string } }) => <text x={0} y={y} dy="0.35em" className="fill-foreground text-label">{nameOf(payload.value)}</text>} />
            <ChartTooltip cursor={{ fill: 'var(--ds-chart-grid)', fillOpacity: 0.5 }} content={<ShareTip />} />
            {/* 폭이 0인 막대는 금액 글자까지 빠지므로, 환불이 더 많은 카테고리도 보이지 않는 폭을 준다. */}
            <Bar dataKey="length" barSize={16} radius={[0, 4, 4, 0]} minPointSize={(_, index) => (shown[index]?.amount ?? 0) > 0 ? 2 : 0.01} isAnimationActive={false} background={{ fill: 'transparent' }} className="cursor-pointer" onClick={(_, index) => onSelect(shown[index].category)}>
              {shown.map((row) => <Cell key={row.category} fill={colors.get(row.category) ?? 'var(--ds-chart-axis)'} />)}
              <LabelList content={({ x, y, width, height, index }) => {
                const row = shown[index ?? -1]
                if (!row) return null
                return <text x={Number(x) + Number(width) + 8} y={Number(y) + Number(height) / 2} dy="0.35em" className="tnum pointer-events-none text-label">
                  {row.share == null ? null : <tspan className="fill-foreground font-semibold">{percent(row.share)}</tspan>}
                  {wide || row.share == null ? <tspan dx={row.share == null ? 0 : 8} className="fill-muted-foreground text-caption">{won(row.amount)}</tspan> : null}
                </text>
              }} />
            </Bar>
          </BarChart>
        </ChartContainer>
      </div>
      {listed.length > SHOWN ? <Button size="sm" variant="outline" className="self-start" aria-expanded={all} onClick={() => setAll(!all)}>{all ? '큰 카테고리만 보기' : `작은 카테고리 ${listed.length - SHOWN}개 더 보기`}</Button> : null}
      <DataTable collapsed label="카테고리별 비중" headers={['카테고리', '비중', '금액']} rows={listed.map((row) => ({ key: row.category, cells: [row.name, row.share == null ? '—' : percent(row.share), won(row.amount)] }))} />
    </Panel>
  </Section>
}
