import { InfoTooltip } from '../../components/ui/info-tooltip'
import { useId, useState, type ReactNode } from 'react'
import { ChevronDown, Search } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Badge } from '../../components/ui/badge'
import { Button } from '../../components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card'
import { Checkbox } from '../../components/ui/checkbox'
import { Input } from '../../components/ui/input'
import { NativeSelect } from '../../components/ui/select'
import { cn } from '../../lib/utils'
import type { TransactionFilterOptionsResponse } from '../../types/transaction'
import { oneOffEventLink } from '../one-off/oneOffLabels'
import { ADVANCED_KEYS, FILTER_OPTIONS, LEDGER_SORTS, isLedgerFlagOn, ledgerListParams, ownsLedgerOption, type LedgerFilters } from './transactionLedgerQuery'

function FilterField({ label, children }: { label: string; children: ReactNode }) {
  return <label className="grid min-w-0 gap-1 text-xs text-muted-foreground"><span>{label}</span>{children}</label>
}

const gridClass = 'grid min-w-0 gap-2 sm:grid-cols-2 xl:grid-cols-4'

function Choice({
  label, all, choices, selected, onChange, blankLabel,
}: {
  label: string; all: string; choices: Record<string, string>
  selected: string | undefined; onChange: (value?: string) => void; blankLabel?: string
}) {
  const choicesWithSelected = selected && !ownsLedgerOption(choices, selected) ? { ...choices, [selected]: selected } : choices
  // Empty exact filter must not be the browser's "all" option.
  const encode = (value: string) => blankLabel ? `exact:${value}` : value
  return (
    <FilterField label={label}>
      <NativeSelect aria-label={label} value={selected === undefined ? '' : encode(selected)} onChange={(event) => {
        const value = event.target.value
        onChange(value ? (blankLabel ? value.slice(6) : value) : undefined)
      }}>
        <option value="">{all}</option>
        {blankLabel && <option value={encode('')}>{blankLabel}</option>}
        {Object.entries(choicesWithSelected).map(([value, text]) => value && <option key={value} value={encode(value)}>{text}</option>)}
      </NativeSelect>
    </FilterField>
  )
}

function names(items: string[] | undefined) {
  return Object.fromEntries((items ?? []).map((item) => [item, item]))
}

export function TransactionLedgerFilters({
  applied, options, onApply, disabled,
}: {
  applied: LedgerFilters
  options?: TransactionFilterOptionsResponse
  onApply: (filters: LedgerFilters) => void
  disabled: boolean
}) {
  const [draft, setDraft] = useState(applied)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const filtersId = useId()
  const activeCount = Object.entries(ledgerListParams(applied, 1)).filter(([key, value]) =>
    !['page', 'per_page', 'search'].includes(key) && value !== undefined && (key !== 'sort' || value !== 'date_desc'),
  ).length
  const set = (key: keyof LedgerFilters, value?: string) => setDraft((current) => ({ ...current, [key]: value }))
  const choice = (key: keyof typeof FILTER_OPTIONS, label: string, all: string, blankLabel?: string) => (
    <Choice label={label} all={all} choices={FILTER_OPTIONS[key]} selected={key === 'one_off' && draft.one_off === 'true' ? 'only' : key === 'one_off' && draft.one_off === 'false' ? 'exclude' : draft[key]} onChange={(value) => set(key, value)} blankLabel={blankLabel} />
  )
  const eventId = Number(draft.one_off_event_id)
  const lineFilter = [
    applied.flow_row, applied.payment_form, applied.adjustability, applied.adjustability_source, applied.one_off_event_id,
    applied.one_off, applied.commitment_kind, applied.spend_scope, applied.uncategorized_major,
  ].some((value) => value !== undefined)

  return (
    <Card>
      <form onSubmit={(event) => { event.preventDefault(); onApply(draft) }}>
        <CardHeader className="hidden md:block">
          <div className="flex items-center gap-1">
            <CardTitle>조회 조건</CardTitle>
            <InfoTooltip label="조회 조건" content={<>적용한 조건과 현재 페이지는 주소에 남습니다. {lineFilter && '흐름 줄 조건은 분석에 들어가는 원화 거래에 적용합니다. 삭제 또는 대체된 거래는 제외됩니다.'}</>} />
          </div>
        </CardHeader>
        <CardContent className="p-2 md:p-4">
          <fieldset disabled={disabled} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-end gap-2 md:grid-cols-2 xl:grid-cols-4">
            <legend className="sr-only">거래 원장 조회 조건</legend>
            {isLedgerFlagOn(applied.uncategorized_major) && (
              <div className="col-span-full flex flex-wrap items-center gap-1">
                <Badge>미분류 대분류 · 원화 지출</Badge>
                <InfoTooltip label="미분류 대분류" content="대분류가 비었거나 ‘미분류’인 지출입니다. 정산된 환불은 원거래의 분류를 따르므로 원장에 표시된 환불의 대분류와 다를 수 있습니다." />
                <Button size="sm" variant="ghost" aria-label="미분류 대분류 필터 해제" onClick={() => onApply({ ...applied, uncategorized_major: undefined })}>필터 해제</Button>
              </div>
            )}
            <div className="relative grid min-w-0 gap-1 text-xs text-muted-foreground">
              <label className="grid min-w-0 gap-1">
                <span className="sr-only md:not-sr-only">거래처·설명·메모 찾기</span>
                <Input type="search" aria-label="거래처·설명·메모 찾기" placeholder="거래처·설명·메모 찾기" className="pr-10 md:pr-3 md:placeholder:text-transparent" value={draft.search ?? ''} onChange={(event) => set('search', event.target.value || undefined)} />
              </label>
              <Button type="submit" variant="ghost" size="icon" aria-label="거래 검색" className="absolute bottom-0.5 right-0.5 md:hidden"><Search aria-hidden="true" className="size-4" /></Button>
            </div>
            <Button size="sm" variant="outline" aria-label={activeCount > 0 ? `필터 (적용 ${activeCount}개)` : '필터'} aria-controls={filtersId} aria-expanded={filtersOpen} className="min-h-10 whitespace-nowrap md:hidden" onClick={() => setFiltersOpen((open) => !open)}>
              필터{activeCount > 0 && <Badge aria-hidden="true">{activeCount}</Badge>}
              <ChevronDown aria-hidden="true" className={cn('size-4', filtersOpen && 'rotate-180')} />
            </Button>
            <div id={filtersId} className={cn('col-span-full min-w-0 gap-2 sm:grid-cols-2 md:contents', filtersOpen ? 'grid' : 'hidden')}>
              {choice('type', '거래 유형', '유형 전체')}
              <Choice label="대분류" all="대분류 전체" blankLabel="대분류 없음" choices={names(options?.category_options)} selected={draft.category_major} onChange={(value) => set('category_major', value)} />
              <FilterField label="정렬">
                <NativeSelect aria-label="정렬" value={draft.sort && ownsLedgerOption(LEDGER_SORTS, draft.sort) ? draft.sort : 'date_desc'} onChange={(event) => set('sort', event.target.value)}>
                  {Object.entries(LEDGER_SORTS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </NativeSelect>
              </FilterField>
              <FilterField label="시작일">
                <Input type="date" aria-label="시작일" value={draft.start_date ?? ''} onChange={(event) => set('start_date', event.target.value || undefined)} />
              </FilterField>
              <FilterField label="종료일">
                <Input type="date" aria-label="종료일" value={draft.end_date ?? ''} onChange={(event) => set('end_date', event.target.value || undefined)} />
              </FilterField>

              <details open={ADVANCED_KEYS.some((key) => applied[key] !== undefined) || undefined} className="col-span-full rounded-md border border-ui-border p-2">
                <summary className="cursor-pointer rounded-sm px-1 py-1 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">상세 조회 조건</summary>
                <div className={`mt-2 ${gridClass}`}>
                  <FilterField label="거래처 정확히 일치">
                    <Input aria-label="거래처 정확히 일치" value={draft.merchant ?? ''} disabled={draft.merchant === ''} placeholder="공백과 기호도 일치" onChange={(event) => set('merchant', event.target.value || undefined)} />
                  </FilterField>
                  <Choice label="소분류" all="소분류 전체" blankLabel="소분류 없음" choices={names(options?.category_minor_options)} selected={draft.category_minor} onChange={(value) => set('category_minor', value)} />
                  {choice('source', '입력 출처', '출처 전체')}
                  <Choice label="결제수단" all="결제수단 전체" choices={names(options?.payment_method_options)} selected={draft.payment_method} onChange={(value) => set('payment_method', value)} />
                  {choice('payment_form', '지급 형태', '지급 형태 전체')}
                  {choice('adjustability', '조정 가능성', '조정 가능성 전체')}
                  {choice('adjustability_source', '조정 가능성 출처', '출처 전체')}
                  {choice('commitment_kind', '약정 종류', '약정 종류 전체', '약정 없음')}
                  {choice('flow_row', '월 흐름표 줄', '흐름표 줄 전체')}
                  {choice('one_off', '일회성 귀속', '일회성 조건 없음')}
                  {choice('spend_scope', '지출 범위', '지출 범위 조건 없음')}
                </div>
                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-sm">
                  <label className="inline-flex items-center gap-2"><Checkbox aria-label="빈 거래처만" checked={draft.merchant === ''} onCheckedChange={(value) => set('merchant', value === true ? '' : undefined)} />빈 거래처만</label>
                  <label className="inline-flex items-center gap-2"><Checkbox aria-label="삭제 포함" checked={isLedgerFlagOn(draft.include_deleted)} onCheckedChange={(value) => set('include_deleted', value === true ? '1' : undefined)} />삭제 포함</label>
                  <label className="inline-flex items-center gap-2"><Checkbox aria-label="고친 것만" checked={isLedgerFlagOn(draft.is_edited)} onCheckedChange={(value) => set('is_edited', value === true ? '1' : undefined)} />고친 것만</label>
                </div>
              </details>

              {eventId > 0 && Number.isSafeInteger(eventId) && (
                <div className="col-span-full flex flex-wrap items-center gap-2">
                  <Link to={oneOffEventLink(eventId)} className="text-sm text-transfer hover:underline">귀속 묶음 보기</Link>
                  <Button size="sm" variant="ghost" onClick={() => {
                    const next = { ...applied, one_off_event_id: undefined }
                    set('one_off_event_id')
                    onApply(next)
                  }}>묶음 필터 해제</Button>
                </div>
              )}
              <div className="col-span-full flex flex-wrap gap-2">
                <Button size="sm" type="submit">적용</Button>
                <Button size="sm" variant="outline" onClick={() => { setDraft({}); onApply({}) }}>초기화</Button>
              </div>
            </div>
          </fieldset>
        </CardContent>
      </form>
    </Card>
  )
}
