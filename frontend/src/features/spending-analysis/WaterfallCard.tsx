import { TitledCard } from '../../components/ui/card'
import { DataTable, QueryMessage } from './AnalysisPrimitives'
import { signedWon, waterfallSteps, won, type ContributionData, type WaterfallStep } from './analysisModel'

function changeTone(amount: number) {
  if (amount > 0) return 'text-expense'
  if (amount < 0) return 'text-income'
  return 'text-muted-foreground'
}

export function WaterfallCard({ data, loading, error, retry }: { data?: ContributionData; loading?: boolean; error?: unknown; retry: () => void }) {
  const steps = data ? waterfallSteps(data) : []
  const deltas = steps.filter((step) => step.kind === 'delta')
  const changeTotal = data?.change_total ?? 0
  const inProgress = data?.comparison.target_month_status === 'in_progress'
  return <TitledCard title="전달 → 선택월 지출 변화" description="전달 순지출 대비 카테고리별 증가·감소를 0 기준선으로 보여줍니다.">
    {inProgress && <p className="mb-3 text-sm text-warn">진행월은 전달 같은 경과일 기준으로 비교합니다.</p>}
    {loading || error ? <QueryMessage loading={loading} error={error} retry={retry} /> : !steps.length ? (
      <p role="status" className="text-sm text-muted-foreground">{data?.comparison.baseline_status === 'none' ? '전달 비교 자료가 없어 지출 변화를 보류합니다.' : '비교 자료 없음'}</p>
    ) : <>
      <div className="mb-4 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md bg-muted px-3 py-2 text-sm tabular-nums">
        <span className="text-muted-foreground">전달 <strong className="font-semibold text-foreground">{won(steps[0].end)}</strong></span>
        <span className={`font-semibold ${changeTone(changeTotal)}`}>{signedWon(changeTotal)}</span>
        <span className="text-muted-foreground">→ 선택월 <strong className="font-semibold text-foreground">{won(steps[steps.length - 1].end)}</strong></span>
      </div>
      {deltas.length > 0 ? <DivergingChangeChart items={deltas} /> : (
        <p className="py-3 text-sm text-muted-foreground">전달과 지출 변동이 없습니다.</p>
      )}
      <DataTable collapsed label="증감 내역" headers={['항목', '증감 / 합계', '반영 후 금액']} rows={steps.map((step) => ({ key: step.id, cells: [step.label, step.kind === 'delta' ? signedWon(step.amount) : won(step.amount), won(step.end)] }))} />
    </>}
  </TitledCard>
}

function DivergingChangeChart({ items }: { items: WaterfallStep[] }) {
  const maxAbs = Math.max(1, ...items.map((item) => Math.abs(item.amount)))
  return <div className="space-y-2.5">
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-[9rem_minmax(0,1fr)_7.5rem] sm:items-center">
      <span className="hidden text-xs text-muted-foreground sm:block">카테고리</span>
      <div className="relative flex items-center justify-between text-xs">
        <span className="font-medium text-income">← 감소</span>
        <span className="absolute left-1/2 -translate-x-1/2 font-medium tabular-nums text-muted-foreground">₩0</span>
        <span className="font-medium text-expense">증가 →</span>
      </div>
      <span className="hidden text-right text-xs text-muted-foreground sm:block">증감</span>
    </div>
    <ul aria-label="전달 대비 카테고리별 지출 증감" className="space-y-2">
      {items.map((step) => {
        const direction = step.amount > 0 ? 'increase' : step.amount < 0 ? 'decrease' : 'flat'
        const widthPct = step.amount === 0 ? 0 : Math.max(1.5, Math.abs(step.amount) / maxAbs * 50)
        return <li key={step.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 sm:grid-cols-[9rem_minmax(0,1fr)_7.5rem]">
          <span className="truncate text-sm text-foreground" title={step.label}>{step.label}</span>
          <span className={`text-right text-sm font-semibold tabular-nums sm:order-3 ${changeTone(step.amount)}`}>
            {signedWon(step.amount)}
          </span>
          <div className="relative col-span-2 h-3 rounded bg-muted sm:order-2 sm:col-span-1" aria-hidden="true">
            <div data-zero-axis="true" className="absolute inset-y-0 left-1/2 z-10 w-px -translate-x-1/2 bg-border-strong" />
            {step.amount !== 0 && <div
              data-direction={direction}
              className={direction === 'increase' ? 'absolute inset-y-0.5 rounded-r' : 'absolute inset-y-0.5 rounded-l'}
              style={{
                background: direction === 'increase' ? 'var(--ds-chart-expense)' : 'var(--ds-chart-income)',
                width: `${widthPct}%`,
                ...(direction === 'increase' ? { left: '50%' } : { right: '50%' }),
              }}
            />}
          </div>
        </li>
      })}
    </ul>
  </div>
}
