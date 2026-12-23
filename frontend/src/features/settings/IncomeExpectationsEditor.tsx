import { useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Wallet } from 'lucide-react'
import { Badge } from '../../ds/Badge'
import { Button } from '../../components/ui/button'
import { Field, TextInput } from '../../ds/Field'
import { CellStrip, ItemTitle, Panel, Section } from '../../ds/layout'
import { ListSkeleton } from '../../ds/Skeleton'
import { ErrorState } from '../../ds/States'
import { formatWon } from '../../ds/format'
import { invalidateLedger } from '../../hooks/invalidateLedger'
import { useMonthProjection } from '../../hooks/useMetrics'
import { useWriteAccess } from '../../hooks/useWriteAccess'
import { apiFetch } from '../../lib/apiClient'
import { cn } from '../../lib/utils'
import type { IncomeProjectionSource } from '../../types/incomeProjection'
import { formatPeriodKo } from '../analysis/periods'
import { SettingCheck, SettingFoot } from './SettingRow'

interface IncomeExpectation {
  source_key: string
  merchant: string
  expected_amount: number
  expected_day: number
  stopped: boolean
}
interface IncomeExpectationsResponse { items: IncomeExpectation[] }
interface ExpectationDraft extends Omit<IncomeExpectation, 'expected_amount' | 'expected_day'> {
  expected_amount: string
  expected_day: string
}

const QUERY_KEY = ['settings', 'income-expectations'] as const
const incomeExpectationsApi = {
  get: () => apiFetch<IncomeExpectationsResponse>('/settings/income-expectations'),
  replace: (items: IncomeExpectation[]) => apiFetch<IncomeExpectationsResponse>('/settings/income-expectations', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items }),
  }),
}

function asDraft(item: IncomeExpectation): ExpectationDraft {
  return { ...item, expected_amount: String(item.expected_amount), expected_day: String(item.expected_day) }
}
function sourceKey(merchant: string): string {
  return `income:${merchant.trim().replace(/\s+/g, ' ').toLowerCase()}`
}
function suggestionDraft(source: IncomeProjectionSource): ExpectationDraft {
  const date = source.expected_date ?? source.expected_date_from ?? source.expected_date_to
  return {
    source_key: source.source_key,
    merchant: source.merchant,
    expected_amount: String(source.expected_amount),
    expected_day: source.expected_day != null ? String(source.expected_day) : date ? String(Number(date.slice(8, 10))) : '',
    stopped: source.status === 'stopped',
  }
}

const GRID = 'md:grid-cols-[minmax(0,1.2fr)_minmax(150px,1fr)_120px_96px]'

/** 수입 한 줄. 칸은 월말 추정이 근거로 삼은 달만 그린다. */
function IncomeRow({ name, sub, badge, amount, periods, source, action, children }: {
  name: string
  sub: string
  badge?: ReactNode
  amount: string
  periods: string[]
  source: IncomeProjectionSource | undefined
  action: ReactNode
  children?: ReactNode
}) {
  const seen = periods.filter((period) => source?.history_periods.includes(period))
  return (
    <li className="border-t border-ui-border first:border-t-0">
      <div className={cn('grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2.5 px-4 py-3 md:px-[18px]', GRID)}>
        <ItemTitle icon={Wallet} title={<span className="inline-flex flex-wrap items-center gap-1.5">{name}{badge}</span>} sub={sub} />
        <div className="col-span-2 row-start-2 md:col-span-1 md:row-start-auto">
          {source && periods.length > 0
            ? <CellStrip label={`${name}: 본 ${periods.length}개월 중 ${seen.length}개월에 들어온 기록`} cells={periods.map((period) => ({ key: period, tone: seen.includes(period) ? 'on' : 'empty', text: `${formatPeriodKo(period)} · ${seen.includes(period) ? '들어온 기록 있음' : '들어온 기록 없음'}` }))} />
            : <p className="text-caption text-muted-foreground">기록에서 찾은 달 없음</p>}
        </div>
        <p className="tnum col-span-2 text-right text-label font-semibold md:col-span-1">{amount}</p>
        <div className="col-start-2 row-start-1 justify-self-end md:col-start-auto md:row-start-auto">{action}</div>
      </div>
      {children}
    </li>
  )
}

export function IncomeExpectationsEditor() {
  const hasWrite = useWriteAccess()
  const client = useQueryClient()
  const saved = useQuery({ queryKey: QUERY_KEY, queryFn: incomeExpectationsApi.get, enabled: hasWrite })
  const projection = useMonthProjection()
  const [draft, setDraft] = useState<ExpectationDraft[] | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const patch = useMutation({
    mutationFn: incomeExpectationsApi.replace,
    onSuccess: async (response) => {
      client.setQueryData(QUERY_KEY, response)
      setDraft(null)
      setOpen(null)
      await invalidateLedger(client, 'incomeExpectations')
    },
  })
  const sources = projection.data?.data.income_sources ?? []
  const periods = [...(projection.data?.data.coverage.adequately_covered_periods ?? [])].sort().slice(-12)
  const items = draft ?? saved.data?.items.map(asDraft) ?? []
  const suggestions = sources.filter((source) =>
    !items.some((item) => item.source_key === source.source_key || sourceKey(item.merchant) === source.source_key),
  )
  const disabled = !hasWrite || patch.isPending || saved.isLoading || saved.isError

  function update(index: number, values: Partial<ExpectationDraft>) {
    setDraft(items.map((item, position) => position === index ? { ...item, ...values } : item))
    setMessage(null)
    setError(null)
  }

  async function save(reset = false) {
    if (disabled) return
    setMessage(null)
    setError(null)
    const payload: IncomeExpectation[] = []
    for (const item of reset ? [] : items) {
      const merchant = item.merchant.trim().replace(/\s+/g, ' ')
      const amount = Number(item.expected_amount)
      const day = Number(item.expected_day)
      if (!merchant || !item.expected_amount.trim() || !Number.isFinite(amount) || amount < 0 || !item.expected_day.trim() || !Number.isInteger(day) || day < 1 || day > 31) {
        setOpen(item.source_key)
        setError('수입처, 0원 이상의 예상 금액, 1~31일의 예정일을 입력해 주세요.')
        return
      }
      const key = sourceKey(merchant)
      if (payload.some((entry) => entry.source_key === key)) {
        setError('같은 수입처는 한 번만 등록할 수 있습니다.')
        return
      }
      payload.push({ source_key: key, merchant, expected_amount: amount, expected_day: day, stopped: item.stopped })
    }
    try {
      await patch.mutateAsync(payload)
      setMessage(payload.length === 0 ? '직접 정한 값을 지우고 기록에서 찾은 값으로 되돌렸습니다.' : '들어올 돈을 저장했습니다.')
    } catch {
      setError('저장하지 못했습니다. 입력한 값은 그대로 있습니다. 다시 해 주세요.')
    }
  }

  function add(item: ExpectationDraft) {
    setDraft([...items, item])
    setOpen(item.source_key)
    setMessage(null)
    setError(null)
  }

  return (
    <Section title="들어올 돈" description="월말 추정에만 씁니다. 기록된 수입은 바뀌지 않습니다."
      help="중단으로 저장한 수입은 월말 추정에서 뺍니다. 그 달에 예정일이 없으면 말일로 봅니다."
      action={hasWrite ? <Button variant="outline" disabled={disabled} onClick={() => add({ source_key: `draft:${Date.now()}`, merchant: '', expected_amount: '', expected_day: '', stopped: false })}><Plus className="size-3.5" aria-hidden="true" />수입 더하기</Button> : null}>
      {!hasWrite ? <Panel className="p-5 text-label text-warn">들어올 돈을 보거나 고치려면 쓰기 권한이 필요합니다.</Panel>
        : saved.isLoading ? <Panel className="p-5"><ListSkeleton rows={3} /></Panel>
        : saved.isError ? <Panel className="p-5"><ErrorState message="들어올 돈을 불러오지 못했습니다" onRetry={() => void saved.refetch()} /></Panel> : (
        <Panel>
          <div aria-hidden="true" className={cn('hidden gap-x-4 border-b border-ui-border bg-bg-side px-[18px] py-2 text-caption text-muted-foreground md:grid', GRID)}>
            <span>수입</span>
            <span className="tnum grid gap-[3px] text-center text-micro" style={{ gridTemplateColumns: `repeat(${Math.max(1, periods.length)}, minmax(0, 1fr))` }}>{periods.map((period) => <span key={period}>{Number(period.slice(5))}월</span>)}</span>
            <span className="text-right">한 달 금액</span><span />
          </div>
          {items.length > 0 ? (
            <ul aria-label="직접 정한 수입">
              {items.map((item, index) => {
                const source = sources.find((entry) => entry.source_key === item.source_key || entry.source_key === sourceKey(item.merchant))
                const name = item.merchant.trim() || '새 수입'
                const expanded = open === item.source_key
                return (
                  <IncomeRow key={item.source_key} name={name} periods={periods} source={source}
                    badge={item.stopped ? <Badge>중단함</Badge> : <Badge variant="accent">직접 정함</Badge>}
                    sub={item.expected_day.trim() ? `매월 ${item.expected_day}일 무렵` : '날짜를 정하지 않음'}
                    amount={item.expected_amount.trim() && Number.isFinite(Number(item.expected_amount)) ? formatWon(Number(item.expected_amount)) : '금액 미정'}
                    action={<Button size="sm" variant="outline" aria-label={`${name} 고치기`} aria-expanded={expanded} disabled={disabled} onClick={() => setOpen(expanded ? null : item.source_key)}>{expanded ? '접기' : '고치기'}</Button>}>
                    {expanded ? (
                      <fieldset disabled={disabled} className="grid gap-3 border-t border-ui-border bg-bg-side px-4 py-3.5 md:px-[18px]">
                        <legend className="sr-only">{name} 고치기</legend>
                        <div className="grid gap-3 sm:grid-cols-3">
                          <Field label="수입 이름"><TextInput className="min-h-9" value={item.merchant} onChange={(event) => update(index, { merchant: event.target.value })} /></Field>
                          <Field label="한 달 금액 (원)"><TextInput className="min-h-9 text-right" type="number" min={0} step="any" value={item.expected_amount} onChange={(event) => update(index, { expected_amount: event.target.value })} /></Field>
                          <Field label="매월 들어오는 날"><TextInput className="min-h-9 text-right" type="number" min={1} max={31} step={1} value={item.expected_day} onChange={(event) => update(index, { expected_day: event.target.value })} /></Field>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <SettingCheck label="더는 들어오지 않음 (추정에서 뺌)" checked={item.stopped} disabled={disabled} onChange={(stopped) => update(index, { stopped })} />
                          <Button size="sm" variant="outline" onClick={() => { setDraft(items.filter((_, position) => position !== index)); setMessage(null); setError(null) }}>목록에서 빼기</Button>
                        </div>
                      </fieldset>
                    ) : null}
                  </IncomeRow>
                )
              })}
            </ul>
          ) : null}
          {suggestions.length > 0 ? (
            <ul aria-label="기록에서 찾은 수입" className={cn(items.length > 0 && 'border-t border-ui-border')}>
              {suggestions.map((source) => {
                const day = suggestionDraft(source).expected_day
                return (
                  <IncomeRow key={source.source_key} name={source.merchant} periods={periods} source={source}
                    badge={<Badge>기록에서 찾음</Badge>} sub={day ? `매월 ${day}일 무렵` : '날짜 근거 없음'} amount={formatWon(source.expected_amount)}
                    action={<Button size="sm" variant="outline" aria-label={`${source.merchant} 직접 정하기`} disabled={disabled} onClick={() => add(suggestionDraft(source))}>직접 정하기</Button>} />
                )
              })}
            </ul>
          ) : null}
          {items.length === 0 && suggestions.length === 0 ? <p className="px-4 py-5 text-label text-muted-foreground md:px-[18px]">기록에서 찾은 정기 수입이 없습니다. 직접 더할 수 있습니다.</p> : null}
          {error ? <p role="alert" className="border-t border-ui-border px-4 py-2.5 text-caption text-warn md:px-[18px]">{error}</p> : null}
          {draft || items.length > 0 ? (
            <SettingFoot note={draft ? '아직 저장하지 않은 변경이 있습니다.' : '목록에서 뺀 수입은 기록에서 다시 찾을 수 있습니다.'}>
              {items.length > 0 ? <Button variant="outline" disabled={disabled} onClick={() => void save(true)}>모두 기록에서 찾은 값으로</Button> : null}
              <Button disabled={disabled || !draft} onClick={() => void save()}>저장</Button>
            </SettingFoot>
          ) : null}
        </Panel>
      )}
      {message ? <p role="status" className="text-caption text-muted-foreground">{message}</p> : null}
    </Section>
  )
}
