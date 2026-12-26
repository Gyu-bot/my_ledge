import { InfoTooltip } from '../../components/ui/info-tooltip'
import { useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { Link } from 'react-router-dom'
import { Badge } from '../../components/ui/badge'
import { Button } from '../../components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '../../components/ui/sheet'
import { Input as TextInput } from '../../components/ui/input'
import { NativeSelect as Select } from '../../components/ui/select'
import { Field } from '../../ds/Field'
import { ListSkeleton } from '../../ds/Skeleton'
import { ErrorState } from '../../ds/States'
import { toast } from '../../ds/toastStore'
import { formatSignedWon } from '../../ds/format'
import {
  useRecurringCommitments,
  useSetTransactionAdjustability,
  useSetTransactionMembership,
  useSetTransferPurpose,
  useTransactionNature,
  useTransferPurposeDetail,
} from '../../hooks/useNature'
import {
  useDeleteTransaction,
  useRestoreTransaction,
  useTransactionDetail,
  useTransactionFilterOptions,
  useTransactionTypePreview,
  useUpdateTransaction,
} from '../../hooks/useTransactions'
import { useOneOffEventActions, useOneOffEvents } from '../../hooks/useOneOffEvents'
import { oneOffEventLink } from '../one-off/oneOffLabels'
import { useWriteAccess } from '../../hooks/useWriteAccess'
import type { AdjustabilityValue, MembershipMode, TransactionNature, TransferPurposeValue } from '../../types/nature'
import type { TransactionResponse, TransactionUpdateRequest } from '../../types/transaction'
import { loadErrorMessage, writeErrorMessage } from '../analysis/text'
import { membershipErrorMessage, recurringCommitmentName } from '../classification/membership'
import {
  ADJUSTABILITY_HELP,
  ADJUSTABILITY_SOURCE_TEXT,
  ADJUSTABILITY_TEXT,
  COMMITMENT_KIND_TEXT,
  TRANSACTION_TYPES,
  TRANSFER_PURPOSES,
  TRANSFER_PURPOSE_TEXT,
  categoryText,
} from '../classification/labels'
import { Gap } from '../../ds/layout'
import { TransactionTypeField } from './TransactionTypeField'

type AdjustabilityChoice = 'inherit' | AdjustabilityValue
type PurposeChoice = 'inherit' | TransferPurposeValue
type MembershipDraft = { mode: MembershipMode; commitmentId: number | null }

function RecurringMembershipFields({ nature, value, onChange, disabled }: {
  nature: TransactionNature
  value: MembershipDraft
  onChange: (value: MembershipDraft) => void
  disabled: boolean
}) {
  const commitments = useRecurringCommitments(value.mode === 'explicit')
  const options = commitments.data?.items ?? []
  const ruleWinner = nature.matching_rule_commitments[0]

  return (
    <fieldset className="flex flex-col gap-2 rounded-md border border-border px-3 py-2.5" disabled={disabled}>
      <legend className="px-1 text-micro text-text-muted">정기 지급 소속</legend>
      <p className="flex flex-wrap items-center gap-1.5 text-caption text-text-secondary">
        현재 소속<Gap />{nature.commitment ? recurringCommitmentName(nature.commitment) : '없음'}
        {nature.outside_period ? <Badge variant="warn">기간 밖</Badge> : null}
      </p>
      <Field label="소속 방식" help={<InfoTooltip label="소속 방식" content={ruleWinner ? `지금 맞는 규칙은 ${recurringCommitmentName(ruleWinner)}${nature.matching_rule_commitments.length > 1 ? ` 외 ${nature.matching_rule_commitments.length - 1}개 겹침` : ''}입니다.` : '이 거래에 맞는 규칙이 없습니다.'} />}>
        <Select value={value.mode} onChange={(event) => onChange({ mode: event.target.value as MembershipMode, commitmentId: null })}>
          <option value="rule">규칙대로</option>
          <option value="explicit">이 묶음에 직접</option>
          <option value="excluded">어떤 묶음에도 넣지 않음</option>
        </Select>
      </Field>
      {value.mode === 'explicit' ? (
        <>
          <Field label="직접 넣을 정기 지급 묶음" help={<InfoTooltip label="직접 넣을 정기 지급 묶음" content="기간 밖 거래도 직접 넣을 수 있습니다." />}>
            <Select value={value.commitmentId ?? ''} disabled={commitments.isLoading || !!commitments.error} onChange={(event) => onChange({ mode: 'explicit', commitmentId: Number(event.target.value) || null })}>
              <option value="">{commitments.isLoading ? '묶음 불러오는 중…' : options.length ? '묶음 선택' : '등록된 묶음 없음'}</option>
              {value.commitmentId != null && !options.some((item) => item.id === value.commitmentId) ? (
                <option value={value.commitmentId} disabled>{nature.commitment?.id === value.commitmentId ? recurringCommitmentName(nature.commitment) : `묶음 #${value.commitmentId}`}</option>
              ) : null}
              {options.map((item) => <option key={item.id} value={item.id}>{recurringCommitmentName(item)}{item.start_date || item.end_date ? ` (${item.start_date ?? '처음'} ~ ${item.end_date ?? '끝 없음'})` : ''}</option>)}
            </Select>
          </Field>
          {commitments.error ? <ErrorState message={loadErrorMessage(commitments.error)} onRetry={() => void commitments.refetch()} /> : null}
        </>
      ) : null}
    </fieldset>
  )
}

interface Draft {
  merchant: string
  category_major_user: string
  category_minor_user: string
  memo: string
  adjustability: AdjustabilityChoice
  purpose: PurposeChoice
}

const FORM_ID = 'transaction-editor-form'

function textDraft(tx: TransactionResponse) {
  return {
    merchant: tx.merchant,
    category_major_user: tx.category_major_user ?? tx.effective_category_major,
    category_minor_user: tx.category_minor_user ?? tx.effective_category_minor ?? '',
    memo: tx.memo ?? '',
  }
}

/** 거래 단위 값이 없을 때 적용되는 값 (소속 묶음 → 카테고리 묶음 → 기본값 → 미정) */
function inheritedAdjustability(nature: TransactionNature): string {
  const { commitment, category_commitment: inherited, category_default: categoryDefault } = nature.levels
  if (commitment) return `${ADJUSTABILITY_TEXT[commitment]} (정기 지급 묶음)`
  if (inherited) {
    const label = nature.inherited_category_commitment?.label
    return `${ADJUSTABILITY_TEXT[inherited]} (${ADJUSTABILITY_SOURCE_TEXT.category_commitment}${label ? `, ${label}` : ''})`
  }
  return categoryDefault ? `${ADJUSTABILITY_TEXT[categoryDefault]} (카테고리 기본값)` : '미정'
}

function paymentFormText(nature: TransactionNature): string {
  if (nature.payment_form === 'committed' && nature.commitment_kind) {
    const name = nature.commitment?.label ?? nature.commitment?.merchant ?? null
    return `약정, ${COMMITMENT_KIND_TEXT[nature.commitment_kind]}${name ? ` (${name})` : ''}`
  }
  if (nature.payment_form === 'ad_hoc') return '수시 지출'
  return '해당 없음'
}

interface EditorBodyProps {
  tx: TransactionResponse
  nature: TransactionNature | undefined
  natureLoading: boolean
  purpose: TransferPurposeValue | 'undecided' | null
  purposeIsOwn: boolean
  draft: Draft
  setDraft: (update: (draft: Draft) => Draft) => void
  hasWrite: boolean
  /** 저장된 유형 그대로일 때만 유형에 딸린 값을 고친다. */
  typeChanged: boolean
  typeField: React.ReactNode
  recurringMembership: React.ReactNode
}

function EditorBody({ tx, nature, natureLoading, purpose, purposeIsOwn, draft, setDraft, hasWrite, typeChanged, typeField, recurringMembership }: EditorBodyProps) {
  const filterOptions = useTransactionFilterOptions()
  const majors = filterOptions.data?.category_options ?? []
  const minors = filterOptions.data?.category_minor_options_by_major?.[draft.category_major_user] ?? []
  const locked = nature?.levels.fixed != null
  const isExpense = !typeChanged && tx.type === '지출'
  const isTransfer = !typeChanged && tx.type === '이체'

  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-md border border-border-subtle bg-bg-inset px-3 py-2 text-caption text-text-muted">
        <div>결제수단: <span className="text-text-secondary">{tx.payment_method || '기록 없음'}</span></div>
        <div>원본 설명: <span className="text-text-secondary">{tx.description}</span></div>
        <div>출처: {tx.source === 'manual' ? '직접 추가' : '가져오기'}{tx.is_edited ? ' → 고친 적 있음' : ''}</div>
        {tx.is_deleted ? <div className="mt-1 text-warn">삭제된 거래입니다. 분석에는 들어가지 않습니다.</div> : null}
      </div>

      <Field label="분석용 거래처">
        <TextInput autoFocus value={draft.merchant} disabled={!hasWrite} onChange={(event) => setDraft((d) => ({ ...d, merchant: event.target.value }))} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="대분류">
          <Select value={draft.category_major_user} disabled={!hasWrite} onChange={(event) => setDraft((d) => ({ ...d, category_major_user: event.target.value, category_minor_user: '' }))}>
            <option value="">미분류(빈 값)</option>
            {!majors.includes(draft.category_major_user) && draft.category_major_user ? <option value={draft.category_major_user}>{draft.category_major_user}</option> : null}
            {majors.filter(Boolean).map((major) => <option key={major} value={major}>{major}</option>)}
          </Select>
        </Field>
        <Field label="소분류">
          <Select value={draft.category_minor_user} disabled={!hasWrite} onChange={(event) => setDraft((d) => ({ ...d, category_minor_user: event.target.value }))}>
            <option value="">없음</option>
            {!minors.includes(draft.category_minor_user) && draft.category_minor_user ? <option value={draft.category_minor_user}>{draft.category_minor_user}</option> : null}
            {minors.map((minor) => <option key={minor} value={minor}>{minor}</option>)}
          </Select>
        </Field>
      </div>

      {typeField}
      {typeChanged ? <p className="text-caption text-text-secondary">조정 가능성, 정기 지급, 이체 목적은 유형을 저장한 뒤 다시 열어 정합니다. 카테고리도 바뀐 유형에 맞는지 확인하세요.</p> : null}
      {recurringMembership}
      {isExpense ? (
        <fieldset className="rounded-md border border-border px-3 py-2.5" disabled={!hasWrite || locked || !nature?.effective}>
          <legend className="px-1 text-micro text-text-muted">조정 가능성 — 지금 이 지출을 줄일 수 있는가</legend>
          {natureLoading ? <ListSkeleton rows={2} /> : nature ? (
            <div className="flex flex-col gap-1.5 text-caption text-text-secondary">
              <p className="text-micro text-text-muted">
                지급 형태: <span className="text-text-secondary">{paymentFormText(nature)}</span>
                <Gap />지금 값: <span className="font-semibold text-text-primary">{nature.adjustability ? ADJUSTABILITY_TEXT[nature.adjustability] : '—'}</span>
                {nature.adjustability_source ? ` (${ADJUSTABILITY_SOURCE_TEXT[nature.adjustability_source]})` : ''}
              </p>
              {locked ? (
                <p className="text-micro text-text-muted">대출·할부에 연결된 거래는 끝날 때까지 보호로 고정됩니다. 바꾸려면 연결을 먼저 풀어야 합니다.</p>
              ) : (
                <>
                  <label className="flex items-start gap-2">
                    <input type="radio" name="tx-adjustability" className="mt-0.5" checked={draft.adjustability === 'inherit'} onChange={() => setDraft((d) => ({ ...d, adjustability: 'inherit' }))} />
                    <span>이 거래에서 따로 정하지 않음 <span className="text-text-muted">— 적용되는 값: {inheritedAdjustability(nature)}</span></span>
                  </label>
                  {(['protected', 'adjustable'] as const).map((value) => (
                    <label key={value} className="flex items-start gap-2">
                      <input type="radio" name="tx-adjustability" className="mt-0.5" checked={draft.adjustability === value} onChange={() => setDraft((d) => ({ ...d, adjustability: value }))} />
                      <span>{ADJUSTABILITY_TEXT[value]} <span className="text-text-muted">— {ADJUSTABILITY_HELP[value]}</span></span>
                    </label>
                  ))}
                </>
              )}
            </div>
          ) : <p className="text-caption text-text-muted">조정 가능성을 읽지 못했습니다.</p>}
        </fieldset>
      ) : null}

      {isTransfer ? (
        <Field
          label="이체 목적"
          help={<InfoTooltip label="이체 목적" content={purpose && !purposeIsOwn ? `지금 값은 규칙에서 정한 ${TRANSFER_PURPOSE_TEXT[purpose]}입니다.` : '수입·지출에는 들어가지 않습니다.'} />}
        >
          <Select value={draft.purpose} disabled={!hasWrite} onChange={(event) => setDraft((d) => ({ ...d, purpose: event.target.value as PurposeChoice }))}>
            <option value="inherit">이 거래에서 따로 정하지 않음</option>
            {TRANSFER_PURPOSES.map((value) => <option key={value} value={value}>{TRANSFER_PURPOSE_TEXT[value]}</option>)}
          </Select>
        </Field>
      ) : null}

      <Field label="메모">
        <TextInput value={draft.memo} disabled={!hasWrite} onChange={(event) => setDraft((d) => ({ ...d, memo: event.target.value }))} />
      </Field>
      <p className="text-micro text-text-faint">Enter 또는 Ctrl+Enter로 저장, Esc로 닫기</p>
    </div>
  )
}

interface TransactionEditorProps {
  transactionId: number | null
  onClose: () => void
  /** 거래 화면처럼 삭제·복원 버튼을 함께 둘 때 */
  allowDelete?: boolean
  trigger?: HTMLElement
}

/**
 * 거래 한 건 고치기 — 분석 화면에서도 그 자리에서 열린다(화면을 떠나지 않으므로
 * 필터와 위치가 그대로 남는다). 거래처·카테고리·유형·메모와 조정 가능성(지출) 또는 이체 목적(이체).
 * 예전 고정/변동·필수/재량·반복 입력은 쓰지 않는다(2.2).
 */
export function TransactionEditor({ transactionId, onClose, allowDelete = false, trigger }: TransactionEditorProps) {
  const opener = useRef(trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : undefined))
  const detail = useTransactionDetail(transactionId)
  const tx = detail.data && detail.data.id === transactionId ? detail.data : undefined
  return (
    <Sheet open={transactionId !== null} onOpenChange={(open) => { if (!open) onClose() }}>
      <SheetContent
        closeLabel="거래 편집창 닫기"
        className="[&_.text-text-muted]:text-muted-foreground [&_.text-text-faint]:text-muted-foreground"
        onEscapeKeyDown={(event) => event.stopPropagation()}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          const target = opener.current?.isConnected && opener.current !== document.body
            ? opener.current
            : document.querySelector<HTMLElement>('[data-transaction-focus-fallback]')
          target?.focus()
        }}
      >
        <SheetTitle className="break-words pr-8 text-lg font-semibold">{tx ? tx.merchant : '거래 고치기'}</SheetTitle>
        <SheetDescription className="mb-4 text-sm text-muted-foreground">
          {tx ? `${tx.date} ${tx.time ?? ''}, ${formatSignedWon(tx.amount)}, ${categoryText(tx.effective_category_major, tx.effective_category_minor)}` : '거래 정보를 불러오는 중입니다.'}
        </SheetDescription>
        {detail.isLoading || (!tx && !detail.error) ? (
          <ListSkeleton rows={5} />
        ) : !tx ? (
          <ErrorState message={loadErrorMessage(detail.error)} onRetry={() => void detail.refetch()} />
        ) : (
          <LoadedEditor key={tx.id} tx={tx} onClose={onClose} allowDelete={allowDelete} />
        )}
      </SheetContent>
    </Sheet>
  )
}

function LoadedEditor({ tx, onClose, allowDelete }: { tx: TransactionResponse; onClose: () => void; allowDelete: boolean }) {
  const hasWrite = useWriteAccess()
  const [typeDraft, setTypeDraft] = useState<string | null>(null)
  const shownType = typeDraft ?? tx.type
  const typeChanged = shownType !== tx.type
  // 원본과 같은 유형을 고르면 따로 저장하지 않고 되돌린다.
  const typeUser = shownType === tx.type_original ? null : TRANSACTION_TYPES.find((type) => type === shownType) ?? null
  const typePreview = useTransactionTypePreview(tx.id, typeUser, typeChanged)
  const typePending = typeChanged && (!typePreview.data || typePreview.isFetching)
  const isExpense = tx.type === '지출'
  const isTransfer = tx.type === '이체'
  const nature = useTransactionNature(tx.id, isExpense)
  const purposeDetail = useTransferPurposeDetail(tx.id, isTransfer)
  const update = useUpdateTransaction()
  const setAdjustability = useSetTransactionAdjustability(true)
  const setMembership = useSetTransactionMembership()
  const setPurpose = useSetTransferPurpose(true)
  const del = useDeleteTransaction()
  const restore = useRestoreTransaction()

  const original = useMemo(() => textDraft(tx), [tx])
  const ownAdjustability: AdjustabilityChoice = nature.data?.levels.transaction ?? 'inherit'
  const ownMembership: MembershipDraft = {
    mode: nature.data?.membership_mode ?? 'rule',
    commitmentId: nature.data?.explicit_commitment_id ?? null,
  }
  const [membershipDraft, setMembershipDraft] = useState<MembershipDraft | null>(null)
  const membership = membershipDraft ?? ownMembership
  const ownPurpose: PurposeChoice =
    purposeDetail.data?.purpose_source === 'transaction' && purposeDetail.data.purpose && purposeDetail.data.purpose !== 'undecided'
      ? purposeDetail.data.purpose
      : 'inherit'
  const [draft, setDraftState] = useState<Draft>({ ...original, adjustability: 'inherit', purpose: 'inherit' })
  const [touched, setTouched] = useState<{ adjustability: boolean; purpose: boolean }>({ adjustability: false, purpose: false })
  // 서버 값이 늦게 오면 사람이 건드리기 전까지는 서버 값을 보여 준다.
  const shown: Draft = {
    ...draft,
    adjustability: touched.adjustability ? draft.adjustability : ownAdjustability,
    purpose: touched.purpose ? draft.purpose : ownPurpose,
  }

  function setDraft(updater: (current: Draft) => Draft) {
    const next = updater(shown)
    setTouched((t) => ({
      adjustability: t.adjustability || next.adjustability !== shown.adjustability,
      purpose: t.purpose || next.purpose !== shown.purpose,
    }))
    setDraftState(next)
  }

  const textChanges: TransactionUpdateRequest = {}
  if (typeChanged) textChanges.type_user = typeUser
  if (shown.merchant !== original.merchant) textChanges.merchant = shown.merchant || null
  if (shown.category_major_user !== original.category_major_user) textChanges.category_major_user = shown.category_major_user || null
  if (shown.category_minor_user !== original.category_minor_user) textChanges.category_minor_user = shown.category_minor_user || null
  if (shown.memo !== original.memo) textChanges.memo = shown.memo || null
  // 유형을 바꾸는 저장에서는 이전 유형에 딸린 값을 보내지 않는다.
  const adjustabilityChanged = !typeChanged && isExpense && nature.data != null && nature.data.levels.fixed == null && shown.adjustability !== ownAdjustability
  const purposeChanged = !typeChanged && isTransfer && purposeDetail.data != null && shown.purpose !== ownPurpose
  const membershipChanged = !typeChanged && isExpense && nature.data?.membership_eligible === true
    && (membership.mode !== ownMembership.mode || membership.commitmentId !== ownMembership.commitmentId)
  const membershipIncomplete = membershipChanged && membership.mode === 'explicit' && membership.commitmentId === null
  const dirty = Object.keys(textChanges).length > 0 || adjustabilityChanged || purposeChanged || membershipChanged
  const pending = update.isPending || setAdjustability.isPending || setPurpose.isPending || setMembership.isPending

  async function save(event?: FormEvent) {
    event?.preventDefault()
    if (!hasWrite || !dirty || pending || membershipIncomplete || typePending) return
    try {
      if (Object.keys(textChanges).length > 0) await update.mutateAsync({ id: tx.id, data: textChanges })
      if (adjustabilityChanged) {
        await setAdjustability.mutateAsync({ id: tx.id, value: shown.adjustability === 'inherit' ? null : shown.adjustability })
      }
      if (purposeChanged) await setPurpose.mutateAsync({ id: tx.id, value: shown.purpose === 'inherit' ? null : shown.purpose })
      if (membershipChanged) {
        if (membership.mode === 'explicit') {
          if (membership.commitmentId === null) return
          await setMembership.mutateAsync({ id: tx.id, data: { mode: 'explicit', commitment_id: membership.commitmentId } })
        } else {
          await setMembership.mutateAsync({ id: tx.id, data: { mode: membership.mode } })
        }
      }
      toast.success('거래를 고쳤습니다', { description: tx.merchant })
      onClose()
    } catch (error) {
      toast.error('저장하지 못했습니다', { description: membershipErrorMessage(error) })
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      void save()
    }
  }

  async function remove() {
    try {
      await del.mutateAsync(tx.id)
      toast.success('거래를 지웠습니다', { action: { label: '되살리기', onClick: () => void restore.mutateAsync(tx.id) } })
      onClose()
    } catch (error) {
      toast.error('지우지 못했습니다', { description: writeErrorMessage(error) })
    }
  }

  async function undelete() {
    try {
      await restore.mutateAsync(tx.id)
      toast.success('거래를 되살렸습니다')
      onClose()
    } catch (error) {
      toast.error('되살리지 못했습니다', { description: writeErrorMessage(error) })
    }
  }

  return (
    <form id={FORM_ID} aria-label="거래 고치기" onSubmit={(event) => void save(event)} onKeyDown={onKeyDown}>
      <EditorBody
        tx={tx}
        nature={nature.data}
        natureLoading={nature.isLoading}
        purpose={purposeDetail.data?.purpose ?? null}
        purposeIsOwn={purposeDetail.data?.purpose_source === 'transaction'}
        draft={shown}
        setDraft={setDraft}
        hasWrite={hasWrite}
        typeChanged={typeChanged}
        typeField={<TransactionTypeField tx={tx} value={shownType} onChange={setTypeDraft} disabled={!hasWrite || pending} preview={typePreview} />}
        recurringMembership={!typeChanged && isExpense && nature.data?.membership_eligible ? (
          <RecurringMembershipFields nature={nature.data} value={membership} onChange={setMembershipDraft} disabled={!hasWrite || pending} />
        ) : null}
      />
      {typeChanged ? null : tx.one_off_event_id != null ? (
        <OneOffMembership id={tx.one_off_event_id} name={tx.one_off_event_name ?? '일회성 묶음'} transactionId={tx.id} hasWrite={hasWrite} counted={isExpense} />
      ) : hasWrite && tx.type === '지출' && tx.currency?.toUpperCase() === 'KRW' && !tx.is_deleted ? (
        <OneOffAttach transactionId={tx.id} />
      ) : null}
      {!hasWrite ? <p className="mt-3 text-caption text-warn"><Badge variant="warn">읽기 전용</Badge> API 키가 없어 고칠 수 없습니다.</p> : null}
      <div className="mt-4 flex flex-wrap justify-between gap-2 border-t border-border-subtle pt-3">
        {allowDelete ? (
          tx.is_deleted ? (
            <Button variant="secondary" disabled={!hasWrite || restore.isPending} onClick={() => void undelete()}>되살리기</Button>
          ) : (
            <Button variant="destructive" disabled={!hasWrite || del.isPending} onClick={() => void remove()}>지우기</Button>
          )
        ) : <span />}
        <div className="flex gap-2">
          <Button variant="ghost" onClick={onClose}>닫기</Button>
          <Button type="submit" variant="default" disabled={!hasWrite || !dirty || pending || membershipIncomplete || typePending}>{pending ? '저장 중…' : '저장'}</Button>
        </div>
      </div>
    </form>
  )
}

function OneOffMembership({ id, name, transactionId, hasWrite, counted }: { id: number; name: string; transactionId: number; hasWrite: boolean; counted: boolean }) {
  const { editMembers } = useOneOffEventActions()

  async function detach() {
    try {
      await editMembers.mutateAsync({ eventId: id, method: 'DELETE', transactionIds: [transactionId] })
      toast.success('묶음에서 거래를 뺐습니다')
    } catch (error) {
      toast.error('소속 해제 실패', { description: writeErrorMessage(error) })
    }
  }

  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-border-subtle p-2">
      <div className="flex min-w-0 items-center gap-2">
        <Badge>일회성</Badge>
        <Link to={oneOffEventLink(id)} className="break-words text-caption text-transfer hover:underline">{name}</Link>
        {counted ? null : <span className="text-micro text-text-muted">지출이 아니라 묶음에 세지 않음</span>}
      </div>
      <Button size="sm" variant="ghost" disabled={!hasWrite || editMembers.isPending} onClick={() => void detach()}>묶음에서 빼기</Button>
    </div>
  )
}

function OneOffAttach({ transactionId }: { transactionId: number }) {
  const [expanded, setExpanded] = useState(false)
  return <div className="mt-3">
    <Button size="sm" variant="outline" onClick={() => setExpanded((value) => !value)} aria-expanded={expanded}>{expanded ? '일회성 묶기 접기' : '일회성 묶기'}</Button>
    {expanded && <ExistingOneOffPicker transactionId={transactionId} onSuccess={() => setExpanded(false)} />}
  </div>
}

function ExistingOneOffPicker({ transactionId, onSuccess }: { transactionId: number; onSuccess: () => void }) {
  const events = useOneOffEvents()
  const { editMembers } = useOneOffEventActions()
  const [eventId, setEventId] = useState('')
  async function attach() {
    try {
      await editMembers.mutateAsync({ eventId: Number(eventId), method: 'POST', transactionIds: [transactionId] })
      toast.success('일회성 묶음에 거래를 넣었습니다')
      onSuccess()
    } catch (error) {
      toast.error('일회성 묶기 실패', { description: writeErrorMessage(error) })
    }
  }
  return <div className="mt-2 flex flex-wrap items-end gap-2">
    <Field label="기존 일회성 묶음"><Select value={eventId} onChange={(event) => setEventId(event.target.value)}>
      <option value="">{events.isLoading ? '불러오는 중…' : '묶음 선택'}</option>
      {(events.data ?? []).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
    </Select></Field>
    <Button size="sm" variant="outline" disabled={!eventId || editMembers.isPending} onClick={() => void attach()}>연결</Button>
    {events.error && <p role="alert" className="text-warn">{loadErrorMessage(events.error)}</p>}
  </div>
}
