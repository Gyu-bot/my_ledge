import { ChevronLeft, ChevronRight } from 'lucide-react'
import { NativeSelect } from '../../components/ui/select'
import { Skeleton } from '../../ds/Skeleton'
import { formatPeriodKo } from './periods'

const STEP = 'grid size-9 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-bg-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-35'

/** 고를 수 있는 달을 기다리는 자리. 아래 본문이 밀리지 않게 같은 높이로 잡는다. */
export function MonthStepperSkeleton() {
  return <Skeleton className="h-[38px] w-52 rounded-md" />
}

/** 앞뒤로 한 달씩, 또는 목록에서 바로 고르는 달 선택. */
export function MonthStepper({ periods, value, onChange, label, inProgress }: {
  periods: string[]
  value: string | null
  onChange: (period: string) => void
  label: string
  /** 아직 끝나지 않은 달. 이름 뒤에 표시한다. */
  inProgress?: string | null
}) {
  const sorted = [...periods].sort()
  const index = value ? sorted.indexOf(value) : -1
  const previous = index > 0 ? sorted[index - 1] : null
  const next = index >= 0 && index < sorted.length - 1 ? sorted[index + 1] : null
  return (
    <div className="inline-flex items-center rounded-md border border-input bg-card">
      <button type="button" className={STEP} aria-label="이전 달" disabled={!previous} onClick={() => previous && onChange(previous)}><ChevronLeft className="size-4" aria-hidden="true" /></button>
      <NativeSelect aria-label={label} value={value ?? ''} onChange={(event) => onChange(event.target.value)} className="tnum min-h-9 border-0 px-1 text-center">
        {sorted.reverse().map((period) => <option key={period} value={period}>{formatPeriodKo(period)}{period === inProgress ? ' (진행월)' : ''}</option>)}
      </NativeSelect>
      <button type="button" className={STEP} aria-label="다음 달" disabled={!next} onClick={() => next && onChange(next)}><ChevronRight className="size-4" aria-hidden="true" /></button>
    </div>
  )
}
