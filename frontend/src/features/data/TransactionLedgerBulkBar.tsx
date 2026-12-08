import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { Card } from '../../components/ui/card'
import { Input } from '../../components/ui/input'
import { NativeSelect } from '../../components/ui/select'
import { formatNetWon } from '../../ds/format'
import { useBulkSetAdjustability, useBulkSetTransferPurpose } from '../../hooks/useNature'
import { useAnalyticsSettings } from '../../hooks/useSettings'
import { useBulkDeletePreview, useBulkDeleteTransactions, useBulkRestorePreview, useBulkRestoreTransactions, useBulkUpdateTransactions } from '../../hooks/useTransactions'
import type { AdjustabilityValue, TransferPurposeValue } from '../../types/nature'
import type { TransactionBulkMutationPreview, TransactionBulkUpdateRequest, TransactionResponse } from '../../types/transaction'
import { writeErrorMessage } from '../analysis/text'
import { ADJUSTABILITY_TEXT, TRANSFER_PURPOSE_TEXT } from '../classification/labels'
import { OneOffBulkPanel } from '../one-off/OneOffBulkPanel'
import { BulkRejections } from '../transactions/BulkRejections'

type EditMode = 'category' | 'adjustability' | 'purpose'
type ConfirmRequest =
  | { action: 'category'; data: TransactionBulkUpdateRequest; description: string }
  | { action: 'delete' | 'restore'; ids: number[]; description: string }

const CONFIRM_LABEL = { category: '수정', delete: '삭제', restore: '복원' }
const ADJUSTABILITIES: AdjustabilityValue[] = ['protected', 'adjustable']
const PURPOSES: TransferPurposeValue[] = ['investment', 'savings', 'internal_move']

function previewText(count: number, preview: TransactionBulkMutationPreview | null) {
  if (!preview) return `선택한 거래 ${count}건`
  const merchants = preview.representative_merchants.join(', ') || '없음'
  return `거래 ${preview.count}건 · ${preview.period_start ?? '—'} ~ ${preview.period_end ?? '—'} · 지출 ${formatNetWon(preview.expense_total)}\n대표 거래처: ${merchants}`
}

function bulkCategoryText(data: TransactionBulkUpdateRequest, rows: TransactionResponse[]) {
  const changes = [data.merchant ? `거래처: ${data.merchant}` : '', data.category_major_user ? `대분류: ${data.category_major_user}` : ''].filter(Boolean).join(' · ')
  const merchants = [...new Set(rows.map((row) => row.merchant).filter(Boolean))].slice(0, 3).join(', ')
  return `선택한 거래 ${data.ids.length}건 · ${changes}${merchants ? `\n대표 거래처: ${merchants}` : ''}`
}

export function TransactionLedgerBulkBar({
  rows, categories, hasWrite, onClear, onBusyChange,
}: {
  rows: TransactionResponse[]
  categories: string[]
  hasWrite: boolean
  onClear: () => void
  onBusyChange: (busy: boolean) => void
}) {
  const ids = rows.map((row) => row.id)
  const deleteIds = rows.filter((row) => !row.is_deleted).map((row) => row.id)
  const restoreIds = rows.filter((row) => row.is_deleted).map((row) => row.id)
  const labels = new Map(rows.map((row) => [row.id, row.merchant]))
  const [mode, setMode] = useState<EditMode>('category')
  const [merchant, setMerchant] = useState('')
  const [category, setCategory] = useState('')
  const [adjustability, setAdjustability] = useState<'' | 'clear' | AdjustabilityValue>('')
  const [purpose, setPurpose] = useState<'' | 'clear' | TransferPurposeValue>('')
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const [oneOffOpen, setOneOffOpen] = useState(false)
  const [confirmation, setConfirmation] = useState<ConfirmRequest | null>(null)
  const dialogTrigger = useRef<HTMLButtonElement | null>(null)

  const bulkUpdate = useBulkUpdateTransactions()
  const bulkAdjustability = useBulkSetAdjustability()
  const bulkPurpose = useBulkSetTransferPurpose()
  const deletePreview = useBulkDeletePreview()
  const deleteTransactions = useBulkDeleteTransactions()
  const restorePreview = useBulkRestorePreview()
  const restoreTransactions = useBulkRestoreTransactions()
  const settings = useAnalyticsSettings().data?.effective.bulk_operations

  const canEdit = hasWrite && !busy && !oneOffOpen && !confirmation
  const requirePreview = settings?.require_preview !== false
  const requireConfirmation = (count: number) => !settings || settings.require_confirmation || count > settings.max_bulk_rows_without_extra_confirmation
  const hasDraft = mode === 'category' ? Boolean(merchant.trim() || category)
    : mode === 'adjustability' ? Boolean(adjustability) : Boolean(purpose)

  function updateBusy(value: boolean) {
    setBusy(value)
    onBusyChange(value)
  }

  async function undoDelete(transactionIds: number[]) {
    if (!hasWrite) return
    try {
      const result = await restoreTransactions.mutateAsync({ ids: transactionIds })
      toast.success(`${result.updated}건 복원 완료`)
    } catch (failure) {
      toast.error('복원 실패', { description: writeErrorMessage(failure) })
    }
  }

  async function save(request: ConfirmRequest) {
    if (!hasWrite) return
    if (request.action === 'category') {
      const result = await bulkUpdate.mutateAsync(request.data)
      toast.success(`${result.updated}건 거래처·카테고리를 고쳤습니다`)
    } else {
      const result = await (request.action === 'delete' ? deleteTransactions : restoreTransactions).mutateAsync({ ids: request.ids })
      if (request.action === 'delete' && settings?.show_undo_after_delete !== false && result.updated === request.ids.length) {
        toast.success(`${result.updated}건 삭제 완료`, {
          action: { label: '방금 삭제 복원', onClick: () => void undoDelete(request.ids) },
        })
      } else {
        toast.success(`${result.updated}건 ${CONFIRM_LABEL[request.action]} 완료`)
      }
    }
    onClear()
  }

  async function run(action: 'edit' | 'delete' | 'restore', trigger: HTMLButtonElement) {
    if (!canEdit || ids.length === 0 || (action === 'edit' && !hasDraft)) return
    setError(null)
    updateBusy(true)
    dialogTrigger.current = trigger
    try {
      if (action === 'edit' && mode === 'adjustability' && adjustability) {
        const result = await bulkAdjustability.mutateAsync({ transaction_ids: ids, adjustability: adjustability === 'clear' ? null : adjustability })
        toast.success(`조정 가능성 ${result.changed_count}건 변경`)
        onClear()
      } else if (action === 'edit' && mode === 'purpose' && purpose) {
        const result = await bulkPurpose.mutateAsync({ transaction_ids: ids, purpose: purpose === 'clear' ? null : purpose })
        toast.success(`이체 목적 ${result.changed_count}건 변경`)
        onClear()
      } else {
        let request: ConfirmRequest
        if (action === 'edit') {
          const data = { ids, ...(merchant.trim() ? { merchant: merchant.trim() } : {}), ...(category ? { category_major_user: category } : {}) }
          request = { action: 'category', data, description: bulkCategoryText(data, rows) }
        } else {
          const actionIds = action === 'delete' ? deleteIds : restoreIds
          if (actionIds.length === 0) return
          const preview = requirePreview ? await (action === 'delete' ? deletePreview : restorePreview).mutateAsync({ ids: actionIds }) : null
          request = { action, ids: actionIds, description: previewText(actionIds.length, preview) }
        }
        if (requirePreview || requireConfirmation(request.action === 'category' ? request.data.ids.length : request.ids.length)) setConfirmation(request)
        else await save(request)
      }
    } catch (failure) {
      setError(failure)
    } finally {
      updateBusy(false)
    }
  }

  async function confirm() {
    if (!confirmation || !hasWrite || busy) return
    updateBusy(true)
    try {
      await save(confirmation)
      setConfirmation(null)
    } catch (failure) {
      setError(failure)
      setConfirmation(null)
    } finally {
      updateBusy(false)
    }
  }

  return (
    <>
      <Card className="sticky bottom-0 z-20 flex flex-col gap-2 p-2.5 shadow-md" aria-label="거래 일괄 작업">
        <div className="flex flex-wrap items-center justify-between gap-1">
          <span className="text-sm font-semibold tabular-nums" role="status">{ids.length}건 선택됨{busy ? ' · 처리 중…' : ''}</span>
          <Button size="sm" variant="ghost" disabled={busy || oneOffOpen} onClick={onClear}>선택 해제</Button>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <NativeSelect aria-label="일괄 작업" value={mode} disabled={!canEdit} onChange={(event) => { setMode(event.target.value as EditMode); setError(null) }}>
            <option value="category">거래처·카테고리</option>
            <option value="adjustability">조정 가능성</option>
            <option value="purpose">이체 목적</option>
          </NativeSelect>
          {mode === 'category' && (
            <>
              <Input className="w-32 min-h-9" aria-label="일괄 거래처" placeholder="거래처 유지" value={merchant} disabled={!canEdit} onChange={(event) => setMerchant(event.target.value)} />
              <NativeSelect aria-label="일괄 대분류" value={category} disabled={!canEdit} onChange={(event) => setCategory(event.target.value)}>
                <option value="">대분류 유지</option>
                {categories.filter(Boolean).map((value) => <option key={value}>{value}</option>)}
              </NativeSelect>
            </>
          )}
          {mode === 'adjustability' && (
            <NativeSelect aria-label="일괄 조정 가능성" value={adjustability} disabled={!canEdit} onChange={(event) => setAdjustability(event.target.value as typeof adjustability)}>
              <option value="">값 선택</option>
              {ADJUSTABILITIES.map((value) => <option key={value} value={value}>{ADJUSTABILITY_TEXT[value]}</option>)}
              <option value="clear">거래 단위 값 지우기</option>
            </NativeSelect>
          )}
          {mode === 'purpose' && (
            <NativeSelect aria-label="일괄 이체 목적" value={purpose} disabled={!canEdit} onChange={(event) => setPurpose(event.target.value as typeof purpose)}>
              <option value="">값 선택</option>
              {PURPOSES.map((value) => <option key={value} value={value}>{TRANSFER_PURPOSE_TEXT[value]}</option>)}
              <option value="clear">거래 단위 목적 지우기</option>
            </NativeSelect>
          )}
          <Button size="sm" disabled={!canEdit || !hasDraft} onClick={(event) => void run('edit', event.currentTarget)}>일괄 적용</Button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Button size="sm" variant="outline" disabled={!canEdit} onClick={() => setOneOffOpen(true)}>일회성 묶음에 추가</Button>
          <Button size="sm" variant="destructive" disabled={!canEdit || deleteIds.length === 0} onClick={(event) => void run('delete', event.currentTarget)}>삭제</Button>
          <Button size="sm" variant="outline" disabled={!canEdit || restoreIds.length === 0} onClick={(event) => void run('restore', event.currentTarget)}>복원</Button>
        </div>
        <BulkRejections error={error} transactionLabels={labels} />
      </Card>

      {confirmation && (
        <AlertDialog open onOpenChange={(open) => { if (!open && !busy) setConfirmation(null) }}>
          <AlertDialogContent onCloseAutoFocus={(event) => {
            event.preventDefault()
            const trigger = dialogTrigger.current
            if (trigger?.isConnected) trigger.focus()
            else document.querySelector<HTMLElement>('[data-ledger-list-heading]')?.focus()
          }}>
            <AlertDialogTitle className="font-semibold">거래 일괄 {CONFIRM_LABEL[confirmation.action]} 확인</AlertDialogTitle>
            <AlertDialogDescription className="whitespace-pre-line text-sm text-muted-foreground [overflow-wrap:anywhere]">{confirmation.description}</AlertDialogDescription>
            <div className="flex flex-wrap justify-end gap-2">
              <AlertDialogCancel asChild><Button size="sm" variant="outline" disabled={busy}>취소</Button></AlertDialogCancel>
              <AlertDialogAction asChild>
                <Button size="sm" variant={confirmation.action === 'delete' ? 'destructive' : 'default'} disabled={!hasWrite || busy} onClick={(event) => {
                  event.preventDefault()
                  void confirm()
                }}>{CONFIRM_LABEL[confirmation.action]} 실행</Button>
              </AlertDialogAction>
            </div>
          </AlertDialogContent>
        </AlertDialog>
      )}
      {oneOffOpen && hasWrite && <OneOffBulkPanel transactionIds={ids} rows={rows} onClose={() => setOneOffOpen(false)} onSaved={onClear} />}
    </>
  )
}
