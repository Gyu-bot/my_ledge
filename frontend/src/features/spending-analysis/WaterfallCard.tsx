import { TitledCard } from '../../components/ui/card'
import { DataTable, QueryMessage, SignedBars } from './AnalysisPrimitives'
import { signedWon, waterfallSteps, won, type ContributionData, type WaterfallStep } from './analysisModel'

export function WaterfallCard({ data, loading, error, retry }: { data?: ContributionData; loading?: boolean; error?: unknown; retry: () => void }) {
  const steps = data ? waterfallSteps(data) : []
  const inProgress = data?.comparison.target_month_status === 'in_progress'
  return <TitledCard title="전달 → 선택월 지출 변화" description="전달 순지출에 카테고리별 증감을 더해 선택월 순지출을 설명합니다.">
    {inProgress && <p className="mb-3 text-sm text-warn">진행월은 전달 같은 경과일 기준으로 비교합니다.</p>}
    {loading || error ? <QueryMessage loading={loading} error={error} retry={retry} /> : !steps.length ? (
      <p role="status" className="text-sm text-muted-foreground">{data?.comparison.baseline_status === 'none' ? '전달 비교 자료가 없어 워터폴을 보류합니다.' : '비교 자료 없음'}</p>
    ) : <>
      <div className="hidden lg:block"><WaterfallGraph steps={steps} /></div>
      <SignedBars className="lg:hidden" items={steps.filter((step) => step.kind === 'delta').map((step) => ({
        id: step.id, name: step.label, amount: step.amount, signed: true,
      }))} />
      <p className="mt-2 text-sm text-muted-foreground">전달 {won(steps[0].end)} {signedWon(data?.change_total ?? 0)} → 선택월 {won(steps[steps.length - 1].end)}</p>
      <DataTable collapsed label="워터폴 값" headers={['항목', '증감 / 합계', '반영 후 금액']} rows={steps.map((step) => ({ key: step.id, cells: [step.label, step.kind === 'delta' ? signedWon(step.amount) : won(step.amount), won(step.end)] }))} />
    </>}
  </TitledCard>
}

function WaterfallGraph({ steps }: { steps: WaterfallStep[] }) {
  const first = steps[0]
  const levels = [first.end, ...steps.slice(1).map((step) => step.end)]
  const low = Math.min(...levels)
  const high = Math.max(...levels)
  const spread = high - low
  // On positive, closely clustered totals, zoom in on the running balances.
  // All deltas still use one linear scale. Only the total columns are clipped.
  const zoomed = spread > 0 && low > spread * 2 && steps.some((step) => step.kind === 'delta')
  const floor = zoomed ? Math.floor(low - spread * 0.15) : Math.min(0, low)
  const ceiling = zoomed ? high + spread * 0.15 : Math.max(1, high)
  const width = 960
  const pitch = width / steps.length
  const y = (value: number) => 166 - (Math.max(value, floor) - floor) / (ceiling - floor) * 140
  return <>
    {zoomed && <p className="mb-1 text-xs text-muted-foreground">축 하단 {won(floor)}부터 확대해 표시합니다. 전달·선택월 막대의 아랫부분은 생략했습니다.</p>}
    <div aria-hidden="true">
      <svg viewBox={`0 0 ${width} 180`} className="block h-40 w-full" preserveAspectRatio="none">
        <line x1={0} x2={width} y1={y(zoomed ? floor : 0)} y2={y(zoomed ? floor : 0)} stroke="var(--ds-chart-axis)" strokeDasharray={zoomed ? '4 3' : undefined} />
        {steps.map((step, index) => {
          const left = (index + 0.21) * pitch
          const top = Math.min(y(step.start), y(step.end))
          const delta = step.kind === 'delta'
          const color = delta ? step.amount > 0 ? 'var(--ds-chart-expense)' : 'var(--ds-chart-income)' : 'var(--ds-chart-2)'
          return <g key={step.id}>
            {index < steps.length - 1 && <line x1={left + pitch * 0.58} x2={left + pitch} y1={y(step.end)} y2={y(step.end)} stroke="var(--ds-chart-axis)" strokeDasharray="4 3" />}
            <rect x={left} y={top} width={pitch * 0.58} height={Math.max(1, Math.abs(y(step.start) - y(step.end)))} rx={2} fill={color} />
            {zoomed && !delta && <path d={`M ${left} 165 l ${pitch * 0.58} -5`} stroke="var(--card)" strokeWidth={2} />}
          </g>
        })}
      </svg>
      <div className="grid text-center text-xs" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
        {steps.map((step) => <div key={step.id} className="min-w-0 px-0.5"><span className="break-keep break-words">{step.label}</span><br /><span className="whitespace-nowrap font-semibold tabular-nums">{step.kind === 'delta' ? signedWon(step.amount) : won(step.amount)}</span></div>)}
      </div>
    </div>
  </>
}
