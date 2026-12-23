import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Badge } from '../../ds/Badge'
import { BulkBar } from '../../ds/BulkBar'
import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { Field, Select, TextInput } from '../../ds/Field'
import { formatSignedWon } from '../../ds/format'
import { Chips, Panel, Section } from '../../ds/layout'
import { Pagination } from '../../ds/Pagination'
import { ListSkeleton } from '../../ds/Skeleton'
import { EmptyState, ErrorState } from '../../ds/States'
import { toast } from '../../ds/toastStore'
import {
  useBulkLinkTransactionsToInstallment, useInstallmentPlans, useInstallmentTransactionMappings,
  useLinkTransactionToInstallment, useUnlinkTransactionFromInstallment,
} from '../../hooks/useTransactions'
import { useWriteAccess } from '../../hooks/useWriteAccess'
import type { InstallmentPlanResponse, InstallmentTransactionMappingItem } from '../../types/transaction'
import { formatDateKo } from '../analysis/periods'
import { loadErrorMessage, writeErrorMessage } from '../analysis/text'
import { InstallmentCompletionButton } from './InstallmentCompletionButton'
import { installmentMappingFilterParams, readInstallmentWorkbenchFilters, writeInstallmentWorkbenchFilters, type InstallmentWorkbenchFilters } from './installmentWorkbenchFilters'

const PAGE_SIZE = 40

function PlanOptions({ plans }: { plans: readonly InstallmentPlanResponse[] }) {
  return <><option value="">계획 고르기</option>{plans.map((plan) => <option key={plan.id} value={plan.id}>{plan.display_name}</option>)}</>
}

function Row({ item, plans, selected, locked, onSelect }: { item: InstallmentTransactionMappingItem; plans: readonly InstallmentPlanResponse[]; selected: boolean; locked: boolean; onSelect: () => void }) {
  const link = useLinkTransactionToInstallment()
  const unlink = useUnlinkTransactionFromInstallment()
  const [open, setOpen] = useState(false)
  const [plan, setPlan] = useState(item.link ? String(item.link.installment_plan_id) : '')
  const [number, setNumber] = useState(item.link ? String(item.link.installment_number) : '1')
  const busy = locked || link.isPending || unlink.isPending
  const parsed = Number(number)

  async function save() {
    try {
      await link.mutateAsync({ id: item.transaction_id, data: { installment_plan_id: Number(plan), installment_number: parsed, memo: null } })
      toast.success('할부에 연결했습니다')
      setOpen(false)
    } catch (error) { toast.error('할부에 연결하지 못했습니다', { description: writeErrorMessage(error) }) }
  }
  async function release() {
    try {
      await unlink.mutateAsync(item.transaction_id)
      toast.success('할부 연결을 풀었습니다')
      setOpen(false)
    } catch (error) { toast.error('연결을 풀지 못했습니다', { description: writeErrorMessage(error) }) }
  }

  return (
    <li className="border-t border-ui-border first:border-t-0">
      <div className="flex items-center gap-3 px-4 py-3 hover:bg-bg-hover md:px-[18px]">
        <Checkbox aria-label={`${item.merchant} 선택`} checked={selected} disabled={locked} onCheckedChange={onSelect} />
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1">
          <div className="min-w-0 flex-1 basis-44"><h4 className="break-words text-label font-semibold">{item.merchant}</h4><p className="tnum text-caption text-muted-foreground">{formatDateKo(item.date)} · {item.payment_method ?? '결제수단 기록 없음'}</p></div>
          {item.link ? <Badge variant="accent">{item.link.installment_plan_display_name} · {item.link.installment_number} / {item.link.total_installments}회차</Badge> : <Badge>연결 안 됨</Badge>}
          <span className="tnum whitespace-nowrap text-label font-semibold">{formatSignedWon(item.amount)}</span>
        </div>
        <Button size="sm" variant="outline" aria-expanded={open} disabled={locked} aria-label={`${item.merchant} ${item.link ? '연결 바꾸기' : '연결하기'}`} onClick={() => setOpen(!open)}>{item.link ? '바꾸기' : '연결'}</Button>
      </div>
      {open ? (
        <div className="flex flex-wrap items-end gap-2 border-t border-ui-border bg-bg-side px-4 py-3 md:px-[18px]">
          <Field label="할부 계획"><Select disabled={busy} value={plan} onChange={(event) => setPlan(event.target.value)}><PlanOptions plans={plans} /></Select></Field>
          <Field label="회차"><TextInput type="number" min={1} className="w-20" disabled={busy} value={number} onChange={(event) => setNumber(event.target.value)} /></Field>
          <Button disabled={busy || !plan || !Number.isInteger(parsed) || parsed < 1} onClick={() => void save()}>저장</Button>
          {item.link ? <Button variant="outline" disabled={busy} onClick={() => void release()}>연결 풀기</Button> : null}
        </div>
      ) : null}
    </li>
  )
}

function Workspace({ applied, onApply }: { applied: InstallmentWorkbenchFilters; onApply: (next: Partial<InstallmentWorkbenchFilters>) => void }) {
  const hasWrite = useWriteAccess()
  const plans = useInstallmentPlans()
  const bulkLink = useBulkLinkTransactionsToInstallment()
  const [search, setSearch] = useState(applied.search)
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [bulkPlan, setBulkPlan] = useState('')
  const [bulkStart, setBulkStart] = useState('1')
  const mappings = useInstallmentTransactionMappings({ page, per_page: PAGE_SIZE, ...installmentMappingFilterParams(applied) })
  const items = mappings.data?.items ?? []
  const total = mappings.data?.total ?? 0
  const planItems = plans.data?.items ?? []
  const allSelected = items.length > 0 && items.every((item) => selected.has(item.transaction_id))
  const locked = !hasWrite || bulkLink.isPending
  const start = Number(bulkStart)

  // 미확인 목록에서는 정리되어 사라진 거래를 고른 목록에서도 뺀다. 그 밖에는 여러 쪽에 걸쳐 고를 수 있다.
  useEffect(() => {
    if (!applied.unconfirmedOnly || !mappings.data) return
    const visible = new Set(mappings.data.items.map((item) => item.transaction_id))
    setSelected((current) => {
      const remaining = new Set([...current].filter((id) => visible.has(id)))
      return remaining.size === current.size ? current : remaining
    })
  }, [applied.unconfirmedOnly, mappings.data])

  const clear = () => { setSelected(new Set()); setBulkPlan('') }

  async function connect() {
    try {
      const result = await bulkLink.mutateAsync({ transaction_ids: [...selected], installment_plan_id: Number(bulkPlan), start_installment_number: start, memo: null })
      toast.success(`${result.updated}건을 할부에 연결했습니다`)
      clear()
    } catch (error) { toast.error('할부에 연결하지 못했습니다', { description: writeErrorMessage(error) }) }
  }

  return (
    <Section level={3} title="할부 거래" description={applied.unconfirmedOnly ? '가져온 자료에 할부 표시가 있지만 아직 연결하지 않은 원화 지출입니다. 이미 끝난 할부는 골라서 등록하지 않을 수 있습니다.' : '할부로 볼 수 있는 거래를 찾아 계획의 회차에 직접 연결합니다.'}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Chips label="연결 상태" value={applied.unconfirmedOnly ? 'unconfirmed' : applied.linked}
          onChange={(value) => onApply(value === 'unconfirmed' ? { unconfirmedOnly: true, linked: 'unlinked', plan: '' } : { unconfirmedOnly: false, linked: value })}
          options={[{ value: 'all', label: '모두' }, { value: 'unlinked', label: '연결 안 됨' }, { value: 'linked', label: '연결됨' }, { value: 'unconfirmed', label: '미확인 표시' }]} />
        <div className="flex flex-wrap items-center gap-1.5">
          <Select aria-label="할부 계획으로 거르기" className="max-w-40" disabled={applied.unconfirmedOnly} value={applied.plan} onChange={(event) => onApply({ plan: event.target.value })}>
            <option value="">모든 계획</option>{planItems.map((plan) => <option key={plan.id} value={plan.id}>{plan.display_name}</option>)}
          </Select>
          <form onSubmit={(event) => { event.preventDefault(); onApply({ search: search.trim() }) }}>
            <TextInput type="search" aria-label="할부 거래 찾기" placeholder="거래처·설명 검색" className="w-40" value={search} onChange={(event) => { setSearch(event.target.value); if (!event.target.value && applied.search) onApply({ search: '' }) }} />
          </form>
        </div>
      </div>
      {mappings.isLoading ? <ListSkeleton rows={6} /> : mappings.error ? (
        <ErrorState message={loadErrorMessage(mappings.error)} onRetry={() => void mappings.refetch()} />
      ) : items.length === 0 ? <Panel className="p-5"><EmptyState message={applied.unconfirmedOnly ? '미확인 표시가 남은 할부 거래가 없습니다.' : '조건에 맞는 할부 거래가 없습니다.'} /></Panel> : (
        <Panel>
          <div className="flex items-center justify-between gap-3 border-b border-ui-border bg-bg-side px-4 py-2 text-caption text-muted-foreground md:px-[18px]">
            <label className="flex items-center gap-3"><Checkbox checked={allSelected} disabled={locked} onCheckedChange={() => setSelected(allSelected ? new Set() : new Set(items.map((item) => item.transaction_id)))} />이 쪽 모두 고르기</label>
            <span className="tnum">{total.toLocaleString('ko-KR')}건 중 {items.length}건</span>
          </div>
          <ul aria-label="할부 거래">
            {items.map((item) => <Row key={`${item.transaction_id}:${item.link?.updated_at ?? ''}`} item={item} plans={planItems} locked={locked} selected={selected.has(item.transaction_id)}
              onSelect={() => setSelected((current) => { const next = new Set(current); if (!next.delete(item.transaction_id)) next.add(item.transaction_id); return next })} />)}
          </ul>
        </Panel>
      )}
      <Pagination page={page} perPage={PAGE_SIZE} total={total} onPageChange={(next) => { if (applied.unconfirmedOnly) clear(); setPage(next) }} />
      <BulkBar count={selected.size} onClear={clear}>
        <Select aria-label="한꺼번에 연결할 계획" disabled={locked} value={bulkPlan} onChange={(event) => setBulkPlan(event.target.value)}><PlanOptions plans={planItems} /></Select>
        <label className="flex items-center gap-1.5 text-label">시작 회차<TextInput type="number" min={1} className="w-16" disabled={locked} value={bulkStart} onChange={(event) => setBulkStart(event.target.value)} /></label>
        <Button disabled={locked || !bulkPlan || !Number.isInteger(start) || start < 1} onClick={() => void connect()}>이어진 회차로 연결</Button>
        {applied.unconfirmedOnly ? (
          <InstallmentCompletionButton key={[...selected].join(',')} disabled={locked || mappings.isLoading || !!mappings.error}
            rows={items.filter((item) => selected.has(item.transaction_id))}
            request={{ action: 'complete', transaction_ids: [...selected] }}
            onReviewed={() => { clear(); setPage(1) }} />
        ) : null}
      </BulkBar>
    </Section>
  )
}

export function InstallmentLinksTab() {
  const [params, setParams] = useSearchParams()
  const applied = readInstallmentWorkbenchFilters(params)
  return <Workspace key={JSON.stringify(applied)} applied={applied}
    onApply={(next) => setParams((current) => writeInstallmentWorkbenchFilters(current, { ...applied, ...next }), { replace: true })} />
}
