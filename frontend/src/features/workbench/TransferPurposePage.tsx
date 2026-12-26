import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ListChecks, Plus } from 'lucide-react'
import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { ConfirmDanger } from '../../ds/ConfirmDanger'
import { Field, Select, TextInput } from '../../ds/Field'
import { Chips, Meta, Notice, PageBody, Panel, Section } from '../../ds/layout'
import { Pick as PickOne } from '../../ds/Pick'
import { ListSkeleton, RowsSkeleton, Skeleton } from '../../ds/Skeleton'
import { EmptyState, ErrorState } from '../../ds/States'
import { toast } from '../../ds/toastStore'
import { formatNetWon, formatSignedWon } from '../../ds/format'
import { useDataStatus, useTransferPurposeList } from '../../hooks/useMetrics'
import {
  useBulkSetTransferPurpose,
  useCreateTransferPurposeRule,
  useDeleteTransferPurposeRule,
  useSetTransferPurpose,
  useTransferPurposeRules,
  useUpdateTransferPurposeRule,
} from '../../hooks/useNature'
import { useTransactionFilterOptions } from '../../hooks/useTransactions'
import { useWriteAccess } from '../../hooks/useWriteAccess'
import { PageHeader } from '../../shell/PageHeader'
import type { TransferPurposeItem } from '../../types/metrics'
import type { TransferPurposeRule, TransferPurposeRuleCreateRequest, TransferPurposeValue, TransferRuleDirection, TransferRuleScope } from '../../types/nature'
import { formatDateKo, lastMonths } from '../analysis/periods'
import { loadErrorMessage, writeErrorMessage } from '../analysis/text'
import { TRANSFER_PURPOSES, TRANSFER_PURPOSE_TEXT, categoryText } from '../classification/labels'
import { netWorthPairLink, parsePairKey } from '../networth/pairs'
import { BulkRejections } from '../transactions/BulkRejections'
import { BULK_TRANSACTION_LIMIT } from '../transactions/bulkEditRejections'
import { TransferChart } from './TransferChart'

/** 목적의 뜻 — 고를 때 옆에 보인다 */
const TRANSFER_PURPOSE_HELP: Record<TransferPurposeValue, string> = {
  investment: '투자 스냅샷에 잡히는 보유분(증권 계좌 등)으로 보내거나 거기서 받은 돈',
  savings: '투자 스냅샷이 아닌 예금·적금으로 보내거나 거기서 받은 돈',
  internal_move: '투자·저축이 아닌, 내 계좌 사이에서 오간 돈. 장부 안의 두 계좌 사이라면 양쪽 거래를 모두 이것으로 정합니다',
  card_payment: '카드로 쓸 때 이미 지출로 센 돈을 카드사에 낸 이체. 지출로 다시 세지 않습니다',
  loan_principal: '마이너스통장 등에 내가 골라서 갚은 원금. 정해진 원리금과 이자는 약정 지급(지출)으로 그대로 둡니다. 장부에 두 계좌가 모두 있으면 양쪽 거래를 모두 이것으로 정합니다(한 번만 셉니다). 다시 빌린 돈은 이것으로 정하지 않습니다',
}

const PICK_OPTIONS = TRANSFER_PURPOSES.map((value) => ({ value, label: TRANSFER_PURPOSE_TEXT[value], title: TRANSFER_PURPOSE_HELP[value] }))

const SOURCE_TEXT: Record<NonNullable<TransferPurposeItem['purpose_source']>, string> = {
  transaction: '이 거래에서 정함',
  rule_merchant: '거래처 규칙',
  rule_category: '카테고리 규칙',
  none: '정하지 않음',
}

const PAGE = 20
const LINK = 'text-accent hover:underline disabled:cursor-not-allowed disabled:text-muted-foreground disabled:no-underline'
const LIST_LIMIT = 2000

function sameMerchant(a: string | null | undefined, b: string | null | undefined): boolean {
  return (a ?? '').trim() !== '' && (a ?? '').trim() === (b ?? '').trim()
}

const DIRECTIONS: TransferRuleDirection[] = ['any', 'sent', 'received']
const DIRECTION_TEXT: Record<TransferRuleDirection, string> = { any: '보낸·받은 모두', sent: '보낸 이체만', received: '받은 이체만' }

function directionMatches(direction: TransferRuleDirection, amount: number): boolean {
  return direction === 'any' || (direction === 'sent' ? amount < 0 : amount > 0)
}

function ruleTarget(rule: Pick<TransferPurposeRule, 'match_scope' | 'merchant' | 'category_major' | 'category_minor' | 'direction'>): string {
  const direction = rule.direction === 'any' ? '' : ` · ${DIRECTION_TEXT[rule.direction]}`
  if (rule.match_scope === 'merchant') return `거래처 '${rule.merchant ?? ''}'${direction}`
  return (rule.category_minor ? `카테고리 '${categoryText(rule.category_major, rule.category_minor)}'` : `카테고리 '${rule.category_major ?? ''}' (소분류 전체)`) + direction
}

// ---------------------------------------------------------------------------
// 거래 한 건
// ---------------------------------------------------------------------------

/** 방향을 고르지 않은 상환 규칙은 다시 빌린 이체까지 상환으로 셀 수 있다 (T106) */
const LOAN_PRINCIPAL_RULE_WARNING = '보낸 이체와 받은 이체에 모두 적용됩니다. 마이너스통장에서 다시 빌린 이체도 섞이는 곳이라면 상환액이 부풀려지니, 갚은 쪽 방향만 고르세요.'

interface MerchantRulePlan {
  merchant: string
  purpose: TransferPurposeValue
  /** 규칙을 만들려는 이체의 금액 (방향의 처음 값) */
  amount: number
  /** 지금 목록의 같은 거래처 이체 */
  rows: TransferPurposeItem[]
  /** 이 거래처의 규칙 (방향마다 하나까지) */
  rules: TransferPurposeRule[]
}

function DirectionSelect({ id, value, disabled, onChange }: { id?: string; value: TransferRuleDirection; disabled: boolean; onChange: (value: TransferRuleDirection) => void }) {
  return (
    <Select id={id} value={value} disabled={disabled} onChange={(event) => onChange(DIRECTIONS.find((direction) => direction === event.target.value) ?? 'any')}>
      {DIRECTIONS.map((direction) => <option key={direction} value={direction}>{DIRECTION_TEXT[direction]}</option>)}
    </Select>
  )
}

function MerchantRuleConfirm({ plan, onDone }: { plan: MerchantRulePlan; onDone: () => void }) {
  const hasWrite = useWriteAccess()
  const create = useCreateTransferPurposeRule()
  const update = useUpdateTransferPurposeRule()
  const pending = create.isPending || update.isPending
  // 상환은 다시 빌린 이체와 섞이기 쉬워, 고른 이체와 같은 방향만으로 시작한다.
  const [direction, setDirection] = useState<TransferRuleDirection>(plan.purpose !== 'loan_principal' || plan.amount === 0 ? 'any' : plan.amount < 0 ? 'sent' : 'received')
  const existing = plan.rules.find((rule) => rule.direction === direction)
  const listed = plan.rows.filter((row) => directionMatches(direction, row.amount))
  const ownMarked = listed.filter((row) => row.purpose_source === 'transaction').length
  // 모두에 거는 규칙보다 한 방향 규칙이 먼저다.
  const narrower = direction !== 'any' ? 0 : listed.filter((row) => row.purpose_source !== 'transaction'
    && plan.rules.some((rule) => rule.direction !== 'any' && directionMatches(rule.direction, row.amount))).length
  const changing = listed.length - ownMarked - narrower
  const received = plan.rows.filter((row) => row.amount > 0).length
  const directionPhrase = direction === 'any' ? '' : direction === 'sent' ? '보낸 ' : '받은 '

  async function apply() {
    if (!hasWrite || pending) return
    try {
      if (existing) await update.mutateAsync({ id: existing.id, data: { purpose: plan.purpose } })
      else await create.mutateAsync({ match_scope: 'merchant', merchant: plan.merchant, direction, purpose: plan.purpose })
      toast.success(`거래처 '${plan.merchant}' 규칙을 '${TRANSFER_PURPOSE_TEXT[plan.purpose]}'(으)로 정했습니다`)
      onDone()
    } catch (error) {
      toast.error('규칙을 저장하지 못했습니다', { description: writeErrorMessage(error) })
    }
  }

  return (
    <div role="group" aria-label="같은 거래처 규칙 확인" className="mt-3 rounded-md bg-accent-bg p-3 text-caption">
      <p className="text-text-primary">
        {existing
          ? `거래처 '${plan.merchant}'의 ${directionPhrase}이체에는 이미 '${TRANSFER_PURPOSE_TEXT[existing.purpose]}' 규칙이 있습니다. 그 규칙을 '${TRANSFER_PURPOSE_TEXT[plan.purpose]}'(으)로 바꿉니다.`
          : `거래처 '${plan.merchant}'의 ${directionPhrase}이체를 '${TRANSFER_PURPOSE_TEXT[plan.purpose]}'(으)로 정하는 규칙을 만듭니다.`}
      </p>
      <Field label="방향" className="mt-2 max-w-48">
        <DirectionSelect value={direction} disabled={!hasWrite || pending} onChange={setDirection} />
      </Field>
      <ul className="mt-2 list-inside list-disc text-text-secondary">
        <li>
          {changing > 0
            ? `지금 목록에서 거래처 이름이 같은 ${directionPhrase}이체 ${listed.length}건 중 ${changing}건의 목적이 이 규칙을 따릅니다.`
            : `지금 목록에서 거래처 이름이 같은 ${directionPhrase}이체 ${listed.length}건 중 바뀌는 이체는 없습니다.`}
        </li>
        {ownMarked > 0 ? <li>{ownMarked}건은 거래에서 직접 정한 값이 있어 그 값을 그대로 둡니다.</li> : null}
        {narrower > 0 ? <li>{narrower}건은 한 방향에만 거는 규칙이 먼저 적용됩니다.</li> : null}
        {plan.purpose === 'loan_principal' && direction === 'any' ? <li>{LOAN_PRINCIPAL_RULE_WARNING} 지금 목록에는 보낸 이체 {plan.rows.length - received}건, 받은 이체 {received}건이 있습니다.</li> : null}
        <li>목록 밖의 같은 거래처 이체와 앞으로 가져올 이체에도 적용됩니다. 규칙은 이 화면 아래에서 고치거나 지울 수 있습니다.</li>
      </ul>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button size="sm" disabled={!hasWrite || pending} onClick={() => void apply()}>
          {pending ? '저장 중…' : existing ? '규칙 바꾸기' : '규칙 만들기'}
        </Button>
        <Button size="sm" variant="secondary" disabled={pending} onClick={onDone}>취소</Button>
      </div>
    </div>
  )
}

function TransferRow({ item, listed, rules, busy, selected, selectionFull, onSelect }: {
  item: TransferPurposeItem
  listed: TransferPurposeItem[]
  rules: TransferPurposeRule[]
  busy: boolean
  selected: boolean
  selectionFull: boolean
  /** 골라서 한꺼번에 정하는 중일 때만 준다 */
  onSelect?: (selected: boolean) => void
}) {
  const hasWrite = useWriteAccess()
  const setPurpose = useSetTransferPurpose()
  const [planOpen, setPlanOpen] = useState(false)
  const own = item.transaction_purpose
  const source = item.purpose_source ?? 'none'
  const decided = item.purpose && item.purpose !== 'undecided' ? item.purpose : null
  const sameRows = listed.filter((row) => sameMerchant(row.merchant, item.merchant))

  async function change(next: '' | TransferPurposeValue) {
    if (!hasWrite || busy || next === (own ?? '')) return
    const previous = own
    try {
      await setPurpose.mutateAsync({ id: item.transaction_id, value: next === '' ? null : next })
      toast.success(next === '' ? '이 거래에서 정한 목적을 지웠습니다' : `목적을 '${TRANSFER_PURPOSE_TEXT[next]}'(으)로 정했습니다`, {
        action: {
          label: '되돌리기',
          onClick: () => void setPurpose.mutateAsync({ id: item.transaction_id, value: previous ?? null }),
        },
      })
    } catch (error) {
      toast.error('목적을 저장하지 못했습니다', { description: writeErrorMessage(error) })
    }
  }

  return (
    <li className="border-t border-ui-border px-4 py-3 first:border-t-0 hover:bg-bg-hover md:px-[18px]">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2.5 md:grid-cols-[minmax(0,1fr)_112px_auto]">
        <div className="flex min-w-0 items-center gap-3">
          {onSelect ? (
            <Checkbox aria-label={`${item.merchant} ${item.date} 이체 #${item.transaction_id} 선택`}
              checked={selected}
              disabled={!hasWrite || busy || setPurpose.isPending || (selectionFull && !selected)}
              onCheckedChange={(checked) => onSelect(checked === true)}
            />
          ) : null}
          <div className="min-w-0">
            <h4 className="break-words text-label font-semibold">{item.merchant || '거래처 없음'}</h4>
            <p className="tnum text-caption text-muted-foreground">
              <Meta parts={[formatDateKo(item.date), item.amount > 0 ? '받음' : null, decided && !own ? SOURCE_TEXT[source] : null]} />
            </p>
            {own ? (
              <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-caption">
                {item.merchant.trim() !== '' ? <button type="button" className={LINK} disabled={!hasWrite || busy} aria-expanded={planOpen} onClick={() => setPlanOpen((open) => !open)}>같은 거래처 {sameRows.length}건에 규칙으로</button> : null}
                <button type="button" className={LINK} disabled={!hasWrite || busy || setPurpose.isPending} aria-label={`${item.merchant} ${item.date} 이체에서 정한 값 지우기`} onClick={() => void change('')}>정한 값 지우기</button>
              </div>
            ) : null}
          </div>
        </div>
        <span className="tnum whitespace-nowrap text-right text-label font-semibold">
          {item.amount < 0 ? formatNetWon(-item.amount) : formatSignedWon(item.amount)}
          {item.amount < 0 ? <span className="sr-only"> 보냄</span> : null}
        </span>
        <PickOne className="col-span-2 max-sm:grid max-sm:w-full max-sm:grid-cols-2 sm:justify-self-start md:col-span-1 md:justify-self-end max-sm:[&>button:nth-child(n+3)]:border-t max-sm:[&>button:nth-child(odd)]:border-l-0 max-sm:[&>button]:justify-center" label={`${item.merchant} ${item.date} 이체의 목적`} options={PICK_OPTIONS} value={decided}
          disabled={!hasWrite || busy || setPurpose.isPending} onChange={(next) => void change(next)} />
      </div>
      {planOpen && own ? (
        <MerchantRuleConfirm
          plan={{
            merchant: item.merchant,
            purpose: own,
            amount: item.amount,
            rows: sameRows,
            rules: rules.filter((rule) => rule.match_scope === 'merchant' && sameMerchant(rule.merchant, item.merchant)),
          }}
          onDone={() => setPlanOpen(false)}
        />
      ) : null}
    </li>
  )
}

function TransferBulkList({ selecting, items, shown, rules }: {
  selecting: boolean
  items: TransferPurposeItem[]
  shown: number
  rules: TransferPurposeRule[]
}) {
  const hasWrite = useWriteAccess()
  const bulk = useBulkSetTransferPurpose()
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [purpose, setPurpose] = useState<'' | 'clear' | TransferPurposeValue>('')
  const [failure, setFailure] = useState<unknown>(null)
  const current = items.filter((item) => selected.has(item.transaction_id))
  const labels = new Map(current.map((item) => [item.transaction_id, `${item.date} ${item.merchant}`]))

  async function save() {
    if (!hasWrite || bulk.isPending || !current.length || !purpose) return
    setFailure(null)
    try {
      const result = await bulk.mutateAsync({
        transaction_ids: [...labels.keys()],
        purpose: purpose === 'clear' ? null : purpose,
      })
      setSelected(new Set())
      setPurpose('')
      toast.success(`선택한 거래 중 ${result.changed_count}건의 이체 목적을 갱신했습니다`)
    } catch (error) {
      setFailure(error)
    }
  }

  return (
    <>
      {selecting ? <div className="flex flex-wrap items-center gap-2 rounded-md bg-muted p-2.5 text-caption" role="group" aria-label="이체 목적 일괄 편집">
        <span role="status" className="text-muted-foreground">{current.length}건 선택 / 최대 {BULK_TRANSACTION_LIMIT}건</span>
        <Select aria-label="선택 거래 이체 목적" value={purpose} disabled={!hasWrite || bulk.isPending || !current.length}
          onChange={(event) => {
            const next = TRANSFER_PURPOSES.find((value) => value === event.target.value)
            setPurpose(next ?? (event.target.value === 'clear' ? 'clear' : ''))
            setFailure(null)
          }}>
          <option value="">목적 고르기</option>
          {TRANSFER_PURPOSES.map((value) => <option key={value} value={value}>{TRANSFER_PURPOSE_TEXT[value]}</option>)}
          <option value="clear">거래에서 정한 값 지우기</option>
        </Select>
        <Button size="sm" disabled={!hasWrite || bulk.isPending || !purpose || !current.length} onClick={() => void save()}>
          {bulk.isPending ? '저장 중…' : '이체 목적 일괄 저장'}
        </Button>
        {current.length > 0 && <Button size="sm" variant="ghost" disabled={bulk.isPending} onClick={() => { setSelected(new Set()); setFailure(null) }}>선택 지우기</Button>}
      </div> : null}
      <BulkRejections error={failure} transactionLabels={labels} />
      <Panel><ul aria-label="이체 목록">
        {items.slice(0, shown).map((item) => (
          <TransferRow key={item.transaction_id} item={item} listed={items} rules={rules}
            busy={bulk.isPending} selected={selected.has(item.transaction_id)} selectionFull={current.length >= BULK_TRANSACTION_LIMIT}
            onSelect={!selecting ? undefined : (checked) => {
              setFailure(null)
              setSelected((previous) => {
                const next = new Set(previous)
                if (checked) {
                  const activeCount = items.filter((row) => next.has(row.transaction_id)).length
                  if (activeCount < BULK_TRANSACTION_LIMIT) next.add(item.transaction_id)
                } else next.delete(item.transaction_id)
                return next
              })
            }}
          />
        ))}
      </ul></Panel>
    </>
  )
}

// ---------------------------------------------------------------------------
// 규칙
// ---------------------------------------------------------------------------

interface RuleDraft {
  match_scope: TransferRuleScope
  merchant: string
  category_major: string
  category_minor: string
  direction: TransferRuleDirection
  purpose: '' | TransferPurposeValue
  label: string
}

const EMPTY_DRAFT: RuleDraft = { match_scope: 'merchant', merchant: '', category_major: '', category_minor: '', direction: 'any', purpose: '', label: '' }

function draftFrom(rule: TransferPurposeRule): RuleDraft {
  return {
    match_scope: rule.match_scope,
    merchant: rule.merchant ?? '',
    category_major: rule.category_major ?? '',
    category_minor: rule.category_minor ?? '',
    direction: rule.direction,
    purpose: rule.purpose,
    label: rule.label ?? '',
  }
}

function RuleForm({
  initial,
  merchants,
  submitLabel,
  pending,
  onSubmit,
  onCancel,
}: {
  initial: RuleDraft
  merchants: string[]
  submitLabel: string
  pending: boolean
  onSubmit: (request: TransferPurposeRuleCreateRequest) => Promise<void>
  onCancel: () => void
}) {
  const hasWrite = useWriteAccess()
  const options = useTransactionFilterOptions()
  const [draft, setDraft] = useState<RuleDraft>(initial)
  const minors = draft.category_major ? options.data?.category_minor_options_by_major[draft.category_major] ?? [] : []
  const keyMissing = draft.match_scope === 'merchant' ? draft.merchant.trim() === '' : draft.category_major === ''
  const listId = `transfer-rule-merchants-${initial.merchant || 'new'}`

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (keyMissing || draft.purpose === '') return
    const request: TransferPurposeRuleCreateRequest =
      draft.match_scope === 'merchant'
        ? { match_scope: 'merchant', merchant: draft.merchant.trim(), direction: draft.direction, purpose: draft.purpose, label: draft.label.trim() || null }
        : { match_scope: 'category', category_major: draft.category_major, category_minor: draft.category_minor || null, direction: draft.direction, purpose: draft.purpose, label: draft.label.trim() || null }
    await onSubmit(request)
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-[auto_minmax(0,1fr)_auto_auto_minmax(0,1fr)_auto]">
      <Field label="범위">
        <Select value={draft.match_scope} disabled={!hasWrite} onChange={(event) => setDraft((d) => ({ ...d, match_scope: event.target.value as TransferRuleScope }))}>
          <option value="merchant">거래처</option>
          <option value="category">카테고리</option>
        </Select>
      </Field>
      {draft.match_scope === 'merchant' ? (
        <Field label="거래처 이름">
          <TextInput
            value={draft.merchant}
            disabled={!hasWrite}
            list={listId}
            placeholder="거래처 이름 그대로"
            onChange={(event) => setDraft((d) => ({ ...d, merchant: event.target.value }))}
          />
        </Field>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <Field label="대분류">
            <Select value={draft.category_major} disabled={!hasWrite} onChange={(event) => setDraft((d) => ({ ...d, category_major: event.target.value, category_minor: '' }))}>
              <option value="">대분류 고르기</option>
              {(options.data?.category_options ?? []).map((major) => <option key={major} value={major}>{major}</option>)}
            </Select>
          </Field>
          <Field label="소분류">
            <Select value={draft.category_minor} disabled={!hasWrite || draft.category_major === ''} onChange={(event) => setDraft((d) => ({ ...d, category_minor: event.target.value }))}>
              <option value="">소분류 전체</option>
              {minors.map((minor) => <option key={minor} value={minor}>{minor}</option>)}
            </Select>
          </Field>
        </div>
      )}
      <Field label="방향">
        <DirectionSelect value={draft.direction} disabled={!hasWrite} onChange={(direction) => setDraft((d) => ({ ...d, direction }))} />
      </Field>
      <Field label="목적">
        <Select value={draft.purpose} disabled={!hasWrite} onChange={(event) => setDraft((d) => ({ ...d, purpose: event.target.value as '' | TransferPurposeValue }))}>
          <option value="">목적 고르기</option>
          {TRANSFER_PURPOSES.map((purpose) => <option key={purpose} value={purpose}>{TRANSFER_PURPOSE_TEXT[purpose]}</option>)}
        </Select>
      </Field>
      <Field label="이름 (선택)">
        <TextInput value={draft.label} disabled={!hasWrite} onChange={(event) => setDraft((d) => ({ ...d, label: event.target.value }))} />
      </Field>
      <div className="flex items-end gap-2">
        <Button type="submit" disabled={!hasWrite || pending || keyMissing || draft.purpose === ''}>
          {pending ? '저장 중…' : submitLabel}
        </Button>
        <Button variant="ghost" onClick={onCancel}>취소</Button>
      </div>
      {draft.purpose === 'loan_principal' && draft.direction === 'any' ? <p className="text-caption text-muted-foreground sm:col-span-2 xl:col-span-full">{LOAN_PRINCIPAL_RULE_WARNING}</p> : null}
      <datalist id={listId}>
        {merchants.map((merchant) => <option key={merchant} value={merchant} />)}
      </datalist>
    </form>
  )
}

function RuleRow({ rule, merchants }: { rule: TransferPurposeRule; merchants: string[] }) {
  const hasWrite = useWriteAccess()
  const update = useUpdateTransferPurposeRule()
  const remove = useDeleteTransferPurposeRule()
  const [editing, setEditing] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  async function save(request: TransferPurposeRuleCreateRequest): Promise<void> {
    try {
      await update.mutateAsync({ id: rule.id, data: request })
      toast.success('규칙을 고쳤습니다')
      setEditing(false)
    } catch (error) {
      toast.error('규칙을 고치지 못했습니다', { description: writeErrorMessage(error) })
    }
  }

  async function destroy() {
    try {
      await remove.mutateAsync(rule.id)
      toast.success('규칙을 지웠습니다')
      setConfirmDelete(false)
    } catch (error) {
      toast.error('지우지 못했습니다', { description: writeErrorMessage(error) })
    }
  }

  return (
    <li className="border-t border-ui-border first:border-t-0">
      <div className="flex items-center gap-x-3 px-4 py-3 md:px-[18px]">
        <div className="min-w-0 flex-1">
          <h4 className="break-words text-label font-medium">{ruleTarget(rule)}</h4>
          <p className="tnum text-caption text-muted-foreground">
            <Meta parts={[rule.label && rule.label !== rule.merchant ? rule.label : null, `이체 ${rule.matched_transfer_count}건에 적용됨`]} />
          </p>
        </div>
        <span className="text-label">{TRANSFER_PURPOSE_TEXT[rule.purpose]}</span>
        <Button size="sm" variant="outline" disabled={!hasWrite} aria-expanded={editing} aria-label={`${ruleTarget(rule)} 규칙 고치기`} onClick={() => setEditing((open) => !open)}>고치기</Button>
      </div>
      {editing ? (
        <div className="grid gap-3 border-t border-ui-border bg-bg-side px-4 py-3 md:px-[18px]">
          <RuleForm initial={draftFrom(rule)} merchants={merchants} submitLabel="고친 내용 저장" pending={update.isPending} onSubmit={save} onCancel={() => setEditing(false)} />
          <Button size="sm" variant="outline" className="justify-self-start text-danger" disabled={!hasWrite} onClick={() => setConfirmDelete(true)}>규칙 지우기</Button>
        </div>
      ) : null}
      <ConfirmDanger
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="이체 목적 규칙 지우기"
        description={`${ruleTarget(rule)} → '${TRANSFER_PURPOSE_TEXT[rule.purpose]}' 규칙을 지웁니다. 이 규칙으로 목적이 정해진 이체 ${rule.matched_transfer_count}건은 다른 규칙이 없으면 다시 '목적 미정'이 됩니다. 거래에서 직접 정한 목적은 그대로입니다.`}
        confirmPhrase="지우기"
        confirmLabel="지우기"
        pending={remove.isPending}
        onConfirm={() => void destroy()}
      />
    </li>
  )
}

function RulesSection({ merchants }: { merchants: string[] }) {
  const rules = useTransferPurposeRules()
  const create = useCreateTransferPurposeRule()
  const hasWrite = useWriteAccess()
  const [creating, setCreating] = useState(false)

  async function add(request: TransferPurposeRuleCreateRequest): Promise<void> {
    try {
      await create.mutateAsync(request)
      toast.success('규칙을 만들었습니다')
      setCreating(false)
    } catch (error) {
      const message = error instanceof Error && error.message.startsWith('409')
        ? '같은 거래처(또는 카테고리)와 방향의 규칙이 이미 있습니다. 아래 목록에서 그 규칙을 고치세요.'
        : writeErrorMessage(error)
      toast.error('규칙을 만들지 못했습니다', { description: message })
    }
  }

  const items = rules.data?.items ?? []
  return (
    <Section level={3} title="이체 목적 규칙"
      help="거래처나 카테고리 단위로 목적을 한 번에 정합니다. 사람이 만든 규칙만 적용되며, 앞으로 가져올 이체에도 적용됩니다. 적용 순서는 이 거래에서 정한 값, 거래처 규칙, 카테고리 규칙이고, 대상이 같으면 한 방향에만 거는 규칙이 먼저입니다."
      action={creating ? null : <Button variant="outline" disabled={!hasWrite} onClick={() => setCreating(true)}><Plus aria-hidden="true" className="size-4" />새 규칙</Button>}>
      {creating ? <Panel className="p-4 md:p-5"><RuleForm initial={EMPTY_DRAFT} merchants={merchants} submitLabel="규칙 만들기" pending={create.isPending} onSubmit={add} onCancel={() => setCreating(false)} /></Panel> : null}
      {rules.isLoading ? (
        <ListSkeleton rows={3} />
      ) : rules.error ? (
        <ErrorState message={loadErrorMessage(rules.error)} onRetry={() => void rules.refetch()} />
      ) : items.length === 0 ? (
        <Panel className="p-5"><EmptyState message="아직 만든 규칙이 없습니다." /></Panel>
      ) : (
        <Panel><ul aria-label="이체 목적 규칙 목록">
          {items.map((rule) => <RuleRow key={rule.id} rule={rule} merchants={merchants} />)}
        </ul></Panel>
      )}
    </Section>
  )
}

// ---------------------------------------------------------------------------
// 화면
// ---------------------------------------------------------------------------

/** 이체 목적 정하기 (T061) — 이체를 금액 큰 순으로 보고, 사람이 목적을 정한다. 추정·추천하지 않는다. */
export function TransferPurposePage() {
  const hasWrite = useWriteAccess()
  const [searchParams, setSearchParams] = useSearchParams()
  const start = searchParams.get('start') ?? ''
  const end = searchParams.get('end') ?? ''
  const undecidedOnly = searchParams.get('undecided') === '1'
  const back = parsePairKey(searchParams.get('from'))
  const [shown, setShown] = useState(PAGE)

  const [selecting, setSelecting] = useState(false)
  const status = useDataStatus()
  const endPeriod = status.data?.in_progress_period ?? status.data?.as_of.last_closed_period ?? null

  const list = useTransferPurposeList({
    start_date: start || undefined,
    end_date: end || undefined,
    purpose: undecidedOnly ? 'undecided' : undefined,
    limit: LIST_LIMIT,
  })
  const rules = useTransferPurposeRules()

  function setParams(changes: Record<string, string | null>) {
    setSearchParams((current) => {
      const params = new URLSearchParams(current)
      for (const [key, value] of Object.entries(changes)) {
        if (value) params.set(key, value)
        else params.delete(key)
      }
      return params
    }, { replace: true })
    setShown(PAGE)
  }

  const data = list.data
  const effective = (data?.items ?? []).filter((item) => item.effective)
  const undecided = (item: TransferPurposeItem) => item.purpose == null || item.purpose === 'undecided'
  const items = [...effective.filter(undecided), ...effective.filter((item) => !undecided(item))]
  const merchants = [...new Set(items.map((item) => item.merchant).filter((merchant) => merchant.trim() !== ''))].sort((a, b) => a.localeCompare(b, 'ko'))

  return (
    <>
      <PageHeader title="이체 목적" />
      <PageBody>
        {back ? (
          <Link to={netWorthPairLink(back)} className="inline-flex items-center gap-1 justify-self-start text-label text-accent hover:underline">
            <ArrowLeft aria-hidden="true" className="size-3.5" />
            자산·부채의 {back.start_date} → {back.end_date} 대조로 돌아가기
          </Link>
        ) : null}
        {!hasWrite ? <Notice>API 키가 없어 목적과 규칙을 바꿀 수 없습니다.</Notice> : null}

        {endPeriod || status.isLoading ? <TransferChart months={endPeriod ? lastMonths(endPeriod, 12) : null} /> : null}

        <Section level={3} title="이체 목록"
          description={!data ? <Skeleton className="my-1 h-3 w-40" /> : data.undecided_activity_total > 0 ? <span className="tnum">목적 미정 {formatNetWon(data.undecided_activity_total)}</span> : undefined}
          help={<dl className="grid gap-2">
            {TRANSFER_PURPOSES.map((purpose) => <div key={purpose}><dt className="font-semibold">{TRANSFER_PURPOSE_TEXT[purpose]}</dt><dd>{TRANSFER_PURPOSE_HELP[purpose]}</dd></div>)}
            <div><dt className="font-semibold">목적 미정 금액</dt><dd>보낸 돈과 받은 돈을 부호 없이 더한 값입니다.</dd></div>
            <div><dt className="font-semibold">순서</dt><dd>목적 미정이 먼저, 그 안에서는 금액이 큰 순서입니다. 화면이 목적을 추정하지 않습니다.</dd></div>
          </dl>}
          action={<Button variant="outline" aria-pressed={selecting} disabled={!hasWrite || !items.length} onClick={() => setSelecting((on) => !on)}><ListChecks aria-hidden="true" className="size-4" />{selecting ? '고르기 끝내기' : '골라서 정하기'}</Button>}
        >
          <div className="flex flex-wrap items-end justify-between gap-2">
            <Chips label="이체 보기" value={undecidedOnly ? 'undecided' : 'all'} onChange={(next) => setParams({ undecided: next === 'undecided' ? '1' : null })}
              options={[{ value: 'all', label: '모두', count: data?.total_count }, { value: 'undecided', label: '목적 미정', count: data?.undecided_count, ariaLabel: '목적 미정만 보기' }]} />
            <div className="flex flex-wrap items-center gap-1.5 text-caption text-muted-foreground">
              <TextInput type="date" value={start} onChange={(event) => setParams({ start: event.target.value || null })} aria-label="기간 시작일" />
              <span aria-hidden="true">~</span>
              <TextInput type="date" value={end} onChange={(event) => setParams({ end: event.target.value || null })} aria-label="기간 끝 날" />
              {start || end ? <Button size="sm" variant="ghost" onClick={() => setParams({ start: null, end: null })}>기간 지우기</Button> : null}
            </div>
          </div>
          {list.isLoading ? (
            <RowsSkeleton rows={PAGE} height={63} />
          ) : list.error || !data ? (
            <ErrorState message={loadErrorMessage(list.error)} onRetry={() => void list.refetch()} />
          ) : items.length === 0 ? (
            <Panel className="p-5"><EmptyState message={undecidedOnly ? '이 기간에 목적이 정해지지 않은 이체가 없습니다.' : '이 기간에 이체가 없습니다.'} /></Panel>
          ) : (
            <>
              <TransferBulkList key={JSON.stringify([start, end, undecidedOnly, selecting])} selecting={selecting} items={items} shown={shown} rules={rules.data?.items ?? []} />
              <div className="tnum flex flex-wrap items-center justify-center gap-2 text-caption text-muted-foreground">
                <span>{items.length.toLocaleString('ko-KR')}건 중 {Math.min(shown, items.length).toLocaleString('ko-KR')}건</span>
                {items.length > shown ? <Button size="sm" variant="outline" onClick={() => setShown((n) => n + PAGE)}>{PAGE}건 더 보기</Button> : null}
                {data.items.length >= LIST_LIMIT ? <span>이체가 많아 금액이 큰 {LIST_LIMIT.toLocaleString('ko-KR')}건까지만 불러왔습니다. 기간을 좁혀 보세요.</span> : null}
              </div>
            </>
          )}
        </Section>

        <RulesSection merchants={merchants} />
      </PageBody>
    </>
  )
}
