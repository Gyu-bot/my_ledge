import { writeErrorMessage } from '../analysis/text'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { Input } from '../../components/ui/input'
import { WorkbenchCard as Card } from '../workbench/WorkbenchCard'
import { Select } from '../../ds/Field'
import { toast } from '../../ds/toastStore'
import {
  useAcceptInstallmentSuggestions,
  useBulkLinkTransactionsToInstallment,
  useInstallmentPlans,
  useInstallmentTransactionMappings,
  useInstallmentTransactionSuggestions,
  useLinkTransactionToInstallment,
  useUnlinkTransactionFromInstallment,
  useUnlinkInactiveTransactionFromInstallment,
} from '../../hooks/useTransactions'
import { useWriteAccess } from '../../hooks/useWriteAccess'
import type { InstallmentLinkStateFilter } from '../../types/transaction'
import { InstallmentMappingsSection } from './InstallmentMappingsSection'
import { InstallmentSuggestionCard, type InstallmentSuggestionDraft } from './InstallmentSuggestionCard'
import { EMPTY_INSTALLMENT_FILTERS, installmentMappingFilterParams, readInstallmentWorkbenchFilters, writeInstallmentWorkbenchFilters, type InstallmentWorkbenchFilters } from './installmentWorkbenchFilters'

const PAGE_SIZE = 40

function getInstallmentSuggestionKey(transactionId: number, installmentPlanId: number) {
  return `${transactionId}:${installmentPlanId}`
}

export function InstallmentLinksTab() {
  const [searchParams, setSearchParams] = useSearchParams()
  const applied = readInstallmentWorkbenchFilters(searchParams)
  return <InstallmentLinksWorkspace
    key={JSON.stringify(applied)}
    applied={applied}
    onApply={(next) => setSearchParams((current) => writeInstallmentWorkbenchFilters(current, next), { replace: true })}
  />
}

function InstallmentLinksWorkspace({ applied, onApply }: {
  applied: InstallmentWorkbenchFilters
  onApply: (filters: InstallmentWorkbenchFilters) => void
}) {
  const hasWrite = useWriteAccess()
  const plans = useInstallmentPlans()
  const [filter, setFilter] = useState(applied)
  const [page, setPage] = useState(1)
  const [suggestionPage, setSuggestionPage] = useState(1)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [bulkPlan, setBulkPlan] = useState('')
  const [bulkStart, setBulkStart] = useState('1')
  const [rowDrafts, setRowDrafts] = useState<Record<number, { plan: string; number: string }>>({})
  const [suggestionRowDrafts, setSuggestionRowDrafts] = useState<Record<string, InstallmentSuggestionDraft>>({})

  const accept = useAcceptInstallmentSuggestions()
  const link = useLinkTransactionToInstallment()
  const unlink = useUnlinkTransactionFromInstallment()
  const unlinkInactive = useUnlinkInactiveTransactionFromInstallment()
  const bulkLink = useBulkLinkTransactionsToInstallment()
  const mappings = useInstallmentTransactionMappings({
    page,
    per_page: PAGE_SIZE,
    ...installmentMappingFilterParams(applied),
  })
  useEffect(() => {
    if (!applied.unconfirmedOnly || !mappings.data) return
    const visible = new Set(mappings.data.items.map((item) => item.transaction_id))
    setSelected((current) => {
      const remaining = new Set([...current].filter((id) => visible.has(id)))
      return remaining.size === current.size ? current : remaining
    })
  }, [applied.unconfirmedOnly, mappings.data])

  const suggestions = useInstallmentTransactionSuggestions({
    page: suggestionPage,
    per_page: PAGE_SIZE,
    installment_plan_id: applied.plan ? Number(applied.plan) : undefined,
  }, !applied.unconfirmedOnly)

  const eligibleSuggestions = (suggestions.data?.items ?? []).filter((item) => item.confidence === 'high' && item.is_usable && !item.conflict_reason && !suggestionRowDrafts[getInstallmentSuggestionKey(item.transaction.transaction_id, item.installment_plan_id)])
  async function acceptSuggested() {
    if (!hasWrite || applied.unconfirmedOnly || !eligibleSuggestions.length) return
    try {
      const result = await accept.mutateAsync({ items: eligibleSuggestions.map((item) => ({ transaction_id: item.transaction.transaction_id, installment_plan_id: item.installment_plan_id, installment_number: item.suggested_installment_number })) })
      toast.success(`${result.updated}건 추천을 수락했습니다`)
    } catch (error) { toast.error('추천 일괄 수락 실패', { description: writeErrorMessage(error) }) }
  }

  const inputCls = 'rounded-md border border-border bg-bg-inset px-2.5 py-1.5 text-caption text-text-secondary'

  async function saveInstallmentLink(transactionId: number, planId: number, number: number) {
    if (!hasWrite) return
    try {
      await link.mutateAsync({
        id: transactionId,
        data: { installment_plan_id: planId, installment_number: number, memo: null },
      })
      toast.success('연결 저장 완료')
    } catch (error) {
      toast.error('연결 실패', { description: String(error) })
    }
  }

  async function saveRow(transactionId: number, fallbackDraft?: { plan: string; number: string }) {
    const draft = rowDrafts[transactionId] ?? fallbackDraft
    const planId = Number(draft?.plan)
    const number = Number(draft?.number)
    if (!Number.isFinite(planId) || !Number.isFinite(number)) {
      toast.error('계획과 회차를 입력하세요')
      return
    }
    await saveInstallmentLink(transactionId, planId, number)
  }

  async function saveSuggestionRow(
    transactionId: number,
    suggestionKey: string,
    fallbackDraft?: InstallmentSuggestionDraft,
  ) {
    const item = suggestions.data?.items.find(
      (candidate) => getInstallmentSuggestionKey(candidate.transaction.transaction_id, candidate.installment_plan_id) === suggestionKey,
    )
    const draft = suggestionRowDrafts[suggestionKey] ?? fallbackDraft
    const planId = Number(draft?.plan ?? item?.installment_plan_id)
    const number = Number(draft?.number)
    if (!Number.isFinite(planId) || !Number.isFinite(number)) {
      toast.error('계획과 회차를 입력하세요')
      return
    }
    await saveInstallmentLink(transactionId, planId, number)
  }

  async function unlinkRow(transactionId: number) {
    if (!hasWrite) return
    try {
      await unlink.mutateAsync(transactionId)
      toast.success('연결 해제 완료')
    } catch (error) {
      toast.error('해제 실패', { description: String(error) })
    }
  }

  async function unlinkInactiveRow(transactionId: number) {
    if (!hasWrite) return
    try {
      await unlinkInactive.mutateAsync(transactionId)
      toast.success('삭제·병합 거래의 연결을 해제했습니다', { description: '갱신된 추천을 확인한 뒤 연결할 수 있습니다' })
    } catch (error) {
      toast.error('연결 해제 실패', { description: String(error) })
    }
  }

  async function applyBulk() {
    if (!hasWrite) return
    const planId = Number(bulkPlan)
    const start = Number(bulkStart)
    if (!Number.isFinite(planId) || !Number.isFinite(start) || selected.size === 0) return
    try {
      const result = await bulkLink.mutateAsync({
        transaction_ids: [...selected],
        installment_plan_id: planId,
        start_installment_number: start,
        memo: null,
      })
      toast.success(`${result.updated}건 일괄 연결 완료`)
      setSelected(new Set())
      setBulkPlan('')
    } catch (error) {
      toast.error('일괄 연결 실패', { description: String(error) })
    }
  }

  return (
    <>
      <Card
        title="할부 연결 검색"
        action={
          <div className="flex gap-2">
            <Button
              onClick={() => {
                onApply(filter)
                setPage(1)
                setSuggestionPage(1)
                setSelected(new Set())
              }}
            >
              적용
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                setFilter(EMPTY_INSTALLMENT_FILTERS)
                onApply(EMPTY_INSTALLMENT_FILTERS)
                setPage(1)
                setSuggestionPage(1)
                setSelected(new Set())
              }}
            >
              초기화
            </Button>
          </div>
        }
        meta={applied.unconfirmedOnly ? "저장된 미확인 표시가 있는 유효 원화 지출만 표시합니다. 연결 추천은 이 목록과 건수에 포함되지 않습니다." : undefined}
      >
        <div className="flex flex-wrap items-center gap-2">
          <Input
            className="w-40 max-w-full"
            aria-label="거래처·설명 검색"
            placeholder="거래처·설명 검색"
            value={filter.search}
            onChange={(event) => setFilter((current) => ({ ...current, search: event.target.value }))}
          />
          <Select
            className={inputCls}
            value={filter.linked}
            disabled={filter.unconfirmedOnly}
            onChange={(event) =>
              setFilter((current) => ({
                ...current,
                linked: event.target.value as InstallmentLinkStateFilter,
              }))
            }
            aria-label="연결 상태"
          >
            <option value="all">연결 상태 전체</option>
            <option value="linked">연결됨</option>
            <option value="unlinked">미연결</option>
          </Select>
          <Select
            className={inputCls}
            value={filter.plan}
            disabled={filter.unconfirmedOnly}
            onChange={(event) => setFilter((current) => ({ ...current, plan: event.target.value }))}
            aria-label="계획"
          >
            <option value="">계획 전체</option>
            {plans.data?.items.map((plan) => (
              <option key={plan.id} value={plan.id}>
                {plan.display_name}
              </option>
            ))}
          </Select>
          <label className="inline-flex items-center gap-2 text-caption text-text-secondary">
            <Checkbox checked={filter.unconfirmedOnly} onCheckedChange={(checked) => setFilter((current) => checked === true
              ? { ...current, unconfirmedOnly: true, linked: 'unlinked', plan: '' }
              : { ...current, unconfirmedOnly: false })} />
            미확인 표시가 있는 미연결 거래만
          </label>
        </div>
        {applied.unconfirmedOnly && (
          <p className="mt-2 text-caption text-muted-foreground">이미 끝난 할부는 현재 페이지에서 거래를 선택해 등록을 생략할 수 있습니다.</p>
        )}
      </Card>

      {!applied.unconfirmedOnly && <>
      <div className="flex flex-wrap items-center justify-between gap-2 text-caption text-text-muted">
        <span>현재 페이지의 신뢰도 높음 · 충돌 없음 · 수정하지 않은 제안 {eligibleSuggestions.length}건을 확인하고 연결합니다.</span>
        <Button disabled={!hasWrite || !eligibleSuggestions.length || accept.isPending || link.isPending || bulkLink.isPending} onClick={() => void acceptSuggested()}>추천 일괄 수락 ({eligibleSuggestions.length})</Button>
      </div>
      <InstallmentSuggestionCard
        hasWrite={hasWrite}
        inputClassName={inputCls}
        isLoading={suggestions.isLoading}
        isSaving={link.isPending}
        isUnlinking={unlinkInactive.isPending}
        onUnlinkInactiveLink={unlinkInactiveRow}
        items={suggestions.data?.items ?? []}
        rowDrafts={suggestionRowDrafts}
        total={suggestions.data?.total ?? 0}
        page={suggestionPage}
        perPage={PAGE_SIZE}
        onPageChange={setSuggestionPage}
        onDraftChange={(suggestionKey, draft) =>
          setSuggestionRowDrafts((current) => ({ ...current, [suggestionKey]: draft }))
        }
        onSaveRow={saveSuggestionRow}
      />
      </>}

      <InstallmentMappingsSection
        bulkPlan={bulkPlan}
        bulkStart={bulkStart}
        hasWrite={hasWrite}
        inputClassName={inputCls}
        isBulkPending={bulkLink.isPending}
        isLoading={mappings.isLoading}
        isLinkPending={link.isPending}
        isUnlinkPending={unlink.isPending}
        unconfirmedOnly={applied.unconfirmedOnly}
        error={mappings.error}
        onRetry={() => void mappings.refetch()}
        items={mappings.data?.items ?? []}
        page={page}
        perPage={PAGE_SIZE}
        plans={plans.data?.items ?? []}
        rowDrafts={rowDrafts}
        selected={selected}
        total={mappings.data?.total ?? 0}
        onBulkPlanChange={setBulkPlan}
        onBulkStartChange={setBulkStart}
        onClearBulkSelection={() => {
          setSelected(new Set())
          setBulkPlan('')
        }}
        onDraftChange={(transactionId, draft) =>
          setRowDrafts((current) => ({ ...current, [transactionId]: draft }))
        }
        onPageChange={(next) => {
          if (applied.unconfirmedOnly) setSelected(new Set())
          setPage(next)
        }}
        onRunBulkLink={applyBulk}
        onSaveRow={saveRow}
        onTogglePageSelection={() =>
          setSelected((current) => {
            const next = new Set(current)
            const items = mappings.data?.items ?? []
            const allSelected = items.every((item) => next.has(item.transaction_id))
            items.forEach((item) => {
              if (allSelected) next.delete(item.transaction_id)
              else next.add(item.transaction_id)
            })
            return next
          })
        }
        onToggleRowSelection={(transactionId) =>
          setSelected((current) => {
            const next = new Set(current)
            if (next.has(transactionId)) next.delete(transactionId)
            else next.add(transactionId)
            return next
          })
        }
        onUnlinkRow={unlinkRow}
      />
    </>
  )
}
