import { useState } from 'react'
import { Plus } from 'lucide-react'
import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { InfoTooltip } from '../../components/ui/info-tooltip'
import { Field, Select, TextInput } from '../../ds/Field'
import { ChartSkeleton, RowsSkeleton } from '../../ds/Skeleton'
import { ErrorState } from '../../ds/States'
import { formatNetWon } from '../../ds/format'
import { Panel, Section } from '../../ds/layout'
import { useCreateSpendingLimit, useSpendingLimitHistory } from '../../hooks/useSpendingLimits'
import { useWriteAccess } from '../../hooks/useWriteAccess'
import type { LimitTargetKind, SpendingLimitRevision } from '../../types/spendingLimits'
import { cn } from '../../lib/utils'
import { formatPeriodKo } from '../analysis/periods'
import { loadErrorMessage } from '../analysis/text'
import { LimitMonths } from './LimitMonths'
import { limitTargetName, limitTargets, type LimitTarget } from './limitText'

const amountText = (row: SpendingLimitRevision) => (row.amount == null ? '한도 없음' : formatNetWon(row.amount))

function saveErrorMessage(error: unknown) {
  if (error instanceof Error && error.message.startsWith('409')) return '이 대상의 마지막 적용 시작월보다 뒤인 달을 입력해 주세요.'
  if (error instanceof Error && error.message.startsWith('422')) return '마감된 달은 바꿀 수 없습니다. 대상·시작월·원 단위 금액을 확인해 주세요.'
  return loadErrorMessage(error)
}

/** 새 한도 한 건. 대상을 정해 놓고 열면 시작 달과 금액만 받는다. */
function LimitForm({ target, onSaved, onCancel }: { target: LimitTarget | null; onSaved: (message: string) => void; onCancel: () => void }) {
  const create = useCreateSpendingLimit()
  const hasWrite = useWriteAccess()
  const [kind, setKind] = useState<LimitTargetKind | ''>(target?.kind ?? '')
  const [value, setValue] = useState(target?.value ?? '')
  const [uncategorized, setUncategorized] = useState(target?.kind === 'category' && target.value === '')
  const [effective, setEffective] = useState('')
  const [amount, setAmount] = useState('')
  const [release, setRelease] = useState(false)
  const [error, setError] = useState('')
  const valid = kind !== ''
    && (kind === 'category' ? uncategorized || value.trim() !== '' : value !== '')
    && /^\d{4}-(0[1-9]|1[0-2])$/.test(effective)
    && (release || (amount.trim() !== '' && Number.isSafeInteger(Number(amount)) && Number(amount) >= 0))

  async function save() {
    if (!valid || !kind) return
    setError('')
    try {
      await create.mutateAsync({ target_kind: kind, target_value: kind === 'category' && uncategorized ? '' : value, effective_from_period: effective, amount: release ? null : Number(amount) })
      onSaved('새 한도를 저장했습니다. 이전 한도 기록은 그대로 남습니다.')
    } catch (failure) {
      setError(saveErrorMessage(failure))
    }
  }

  return (
    <form aria-label={target ? `${target.name} 한도 바꾸기` : '한도 더하기'} onSubmit={(event) => { event.preventDefault(); void save() }} className="grid gap-3 border-t border-ui-border bg-bg-side px-4 py-3.5 md:px-[18px]">
      {target ? null : (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="한도 단위"><Select className="min-h-9" value={kind} disabled={!hasWrite} onChange={(event) => {
            const next = event.target.value
            setKind(next === 'category' || next === 'adjustability' ? next : ''); setValue(''); setUncategorized(false)
          }}>
            <option value="">고르기</option><option value="category">카테고리 (대분류)</option><option value="adjustability">조정 가능성</option>
          </Select></Field>
          {kind === 'adjustability' ? (
            <Field label="한도 대상"><Select className="min-h-9" value={value} disabled={!hasWrite} onChange={(event) => setValue(event.target.value)}>
              <option value="">고르기</option><option value="protected">보호</option><option value="adjustable">조정 가능</option><option value="undecided">미정</option>
            </Select></Field>
          ) : (
            <Field label="카테고리 대분류" help={<InfoTooltip label="카테고리 대분류" content="기록에 쓰인 대분류 이름을 그대로 적습니다." />}>
              <TextInput className="min-h-9" value={value} maxLength={50} disabled={!hasWrite || kind !== 'category' || uncategorized} onChange={(event) => setValue(event.target.value)} />
            </Field>
          )}
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="적용 시작월"><TextInput className="min-h-9" type="month" required value={effective} disabled={!hasWrite} onChange={(event) => setEffective(event.target.value)} /></Field>
        <Field label="월 한도 (원)" help={<InfoTooltip label="월 한도" content="0원도 한도입니다. 한도를 없애려면 아래에서 고릅니다." />}>
          <TextInput className="min-h-9 text-right" type="number" min={0} step={1} required={!release} value={amount} disabled={!hasWrite || release} onChange={(event) => setAmount(event.target.value)} />
        </Field>
      </div>
      {!target && kind === 'category' ? <label className="flex items-center gap-2 text-label"><Checkbox checked={uncategorized} disabled={!hasWrite} onCheckedChange={(next) => { setUncategorized(next === true); setValue('') }} /><span>미분류를 대상으로 정하기</span></label> : null}
      <label className="flex items-center gap-2 text-label"><Checkbox checked={release} disabled={!hasWrite} onCheckedChange={(next) => setRelease(next === true)} /><span>이 달부터 한도 없애기</span></label>
      {error ? <p role="alert" className="text-caption text-warn">{error}</p> : null}
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="outline" onClick={onCancel}>닫기</Button>
        <Button size="sm" type="submit" disabled={!hasWrite || !valid || create.isPending}>한도 저장</Button>
      </div>
    </form>
  )
}

/** 사람이 정한 월 한도. 바꾸면 새 기록이 더해지고 지난 달의 비교는 그대로다. */
export function SpendingLimitsEditor() {
  const history = useSpendingLimitHistory()
  const hasWrite = useWriteAccess()
  const [open, setOpen] = useState<string | null>(null)
  const [picked, setPicked] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const targets = limitTargets(history.data?.revisions ?? [])
  const shown = targets.find((target) => target.key === picked) ?? targets[0]
  const lastClosed = history.data?.last_closed_period ?? null
  const toggle = (key: string) => { setOpen((current) => (current === key ? null : key)); setMessage('') }
  const saved = (text: string) => { setOpen(null); setMessage(text) }

  return (
    <div id="spending-limits" className="min-w-0 scroll-mt-20">
      <Section title="지출 한도" help={history.data?.history_rule}
        description={<>직접 정한 금액만 씁니다. 고치면 적용 시작 달부터 새 한도로 비교합니다.{lastClosed ? ` ${formatPeriodKo(lastClosed)}까지 마감되어 그 뒤의 달부터 정할 수 있습니다.` : ''}</>}>
        {history.isLoading ? <div className="grid items-start gap-4 lg:grid-cols-2"><Panel className="p-4 md:p-5"><ChartSkeleton height={278} /></Panel><RowsSkeleton rows={3} height={65} /></div>
          : history.error ? <Panel className="p-5"><ErrorState message={loadErrorMessage(history.error)} onRetry={() => void history.refetch()} /></Panel> : (
          <div className={cn('grid items-start gap-4 [&>*]:min-w-0', shown && lastClosed && 'lg:grid-cols-2')}>
            {shown && lastClosed ? (
              <Panel className="grid gap-3 p-4 md:p-5">
                <h3 className="text-label font-semibold">{shown.name}, 최근 6개월</h3>
                <LimitMonths target={shown} lastClosed={lastClosed} />
                <p className="text-caption text-muted-foreground">가로선이 그 달의 한도입니다. 진한 막대는 한도를 넘은 달입니다.</p>
              </Panel>
            ) : null}
            <Panel>
              {targets.length > 0 ? (
                <ul aria-label="정한 한도">
                  {targets.map((target) => (
                    <li key={target.key} className="border-t border-ui-border first:border-t-0">
                      <div className={cn('grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 px-4 py-3 md:px-[18px]', targets.length > 1 && target.key === shown?.key && 'bg-accent-bg/50')}>
                        <div className="min-w-0">
                          {targets.length > 1 ? (
                            <button type="button" aria-pressed={target.key === shown?.key} onClick={() => setPicked(target.key)} title="그래프로 보기"
                              className="max-w-full break-words rounded-sm text-left text-label font-semibold hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{target.name}</button>
                          ) : <h3 className="break-words text-label font-semibold">{target.name}</h3>}
                          <p className="tnum text-caption text-muted-foreground">{formatPeriodKo(target.latest.effective_from_period)}부터{target.previous ? `, 그 전 ${amountText(target.previous)}` : ''}</p>
                        </div>
                        <p className="tnum text-right text-label font-semibold">{amountText(target.latest)}</p>
                        <Button size="sm" variant="outline" aria-label={`${target.name} 한도 바꾸기`} aria-expanded={open === target.key} disabled={!hasWrite} onClick={() => toggle(target.key)}>바꾸기</Button>
                      </div>
                      {open === target.key ? <LimitForm target={target} onSaved={saved} onCancel={() => setOpen(null)} /> : null}
                    </li>
                  ))}
                </ul>
              ) : <p className="px-4 py-4 text-label text-muted-foreground md:px-[18px]">정한 한도가 없습니다.</p>}
              {open === 'new' ? <LimitForm target={null} onSaved={saved} onCancel={() => setOpen(null)} /> : (
                <div className="border-t border-ui-border px-4 py-3 md:px-[18px]"><Button size="sm" variant="outline" disabled={!hasWrite} onClick={() => toggle('new')}><Plus className="size-3.5" aria-hidden="true" />한도 더하기</Button></div>
              )}
            </Panel>
          </div>
        )}
        <p role="status" className="text-caption text-muted-foreground empty:hidden">{message}</p>
        {!hasWrite ? <p className="text-caption text-warn">읽기만 할 수 있습니다. 한도를 바꾸려면 쓰기 권한이 필요합니다.</p> : null}
        {history.data?.revisions.length ? (
          <details className="text-caption text-muted-foreground">
            <summary className="cursor-pointer">바꾼 기록 {history.data.revisions.length}건</summary>
            <ul aria-label="한도 변경 이력" className="tnum mt-2 grid gap-1">
              {history.data.revisions.map((row) => <li key={row.id}>{limitTargetName(row.target_kind, row.target_value)}, {formatPeriodKo(row.effective_from_period)}부터 {amountText(row)}</li>)}
            </ul>
          </details>
        ) : null}
      </Section>
    </div>
  )
}
