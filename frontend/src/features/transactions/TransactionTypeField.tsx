import { InfoTooltip } from '../../components/ui/info-tooltip'
import { NativeSelect as Select } from '../../components/ui/select'
import { Button } from '../../components/ui/button'
import { Field } from '../../ds/Field'
import { ListSkeleton } from '../../ds/Skeleton'
import { ErrorState } from '../../ds/States'
import { formatWon } from '../../ds/format'
import type { useTransactionTypePreview } from '../../hooks/useTransactions'
import type { TransactionResponse, TransactionTypeEffect, TransactionTypePreview } from '../../types/transaction'
import { loadErrorMessage } from '../analysis/text'
import { ADJUSTABILITY_TEXT, TRANSACTION_TYPES, TRANSFER_PURPOSE_TEXT } from '../classification/labels'

function codeText(labels: Record<string, string>, code: string): string {
  return labels[code] ?? code
}

function effectText(effect: TransactionTypeEffect): string {
  switch (effect.kind) {
    case 'loan': return `대출 상환 연결: ${effect.label}`
    case 'installment': return `할부 연결: ${effect.label}${effect.installment_number != null ? ` ${effect.installment_number}회차` : ''}`
    case 'recurring': return `정기 지급: ${effect.label}`
    case 'adjustability': return `조정 가능성: ${codeText(ADJUSTABILITY_TEXT, effect.label)}`
    case 'one_off': return `일회성 묶음: ${effect.label}`
    case 'refund': return `환불 짝: ${effect.label}${effect.amount != null ? ` ${formatWon(effect.amount)}` : ''}`
    case 'transfer_purpose': return `이체 목적: ${codeText(TRANSFER_PURPOSE_TEXT, effect.label)}`
  }
}

function EffectList({ title, effects }: { title: string; effects: TransactionTypeEffect[] }) {
  if (effects.length === 0) return null
  return (
    <div>
      <p className="font-medium text-text-primary">{title}</p>
      <ul aria-label={title} className="list-disc pl-4">
        {effects.map((effect) => (
          <li key={`${effect.kind}:${effect.label}:${effect.related_transaction_id ?? ''}`} className="[overflow-wrap:anywhere]">
            {effectText(effect)}{effect.origin === 'rule' ? ' (규칙)' : ''}
          </li>
        ))}
      </ul>
    </div>
  )
}

function PreviewDetail({ preview }: { preview: TransactionTypePreview }) {
  const { type_current: before, type_next: after, stops, starts } = preview
  return (
    <>
      <p className="font-medium text-text-primary">유형 {before} → {after}</p>
      {!preview.in_analysis ? <p>분석에 들어가지 않는 거래라 합계는 바뀌지 않습니다.</p> : null}
      {preview.sign_notice === 'expense_refund' ? <p className="text-warn">! 금액이 양수입니다. 지출로 바꾸면 환불로 보고 그만큼 지출에서 뺍니다.</p> : null}
      {preview.sign_notice === 'income_negative' ? <p className="text-warn">! 금액이 음수입니다. 수입으로 바꾸면 그만큼 수입 합계가 줄어듭니다.</p> : null}
      <EffectList title="풀리는 연결" effects={stops} />
      {stops.some((effect) => effect.origin === 'stored') ? <p>연결 기록은 지우지 않습니다. 유형을 되돌리면 다시 적용됩니다.</p> : null}
      <EffectList title="새로 적용되는 연결" effects={starts} />
      {preview.in_analysis && stops.length === 0 && starts.length === 0 ? <p>풀리거나 새로 적용되는 연결이 없습니다.</p> : null}
    </>
  )
}

/** 유형 고치기 — 저장하기 전에 풀리는 연결과 부호를 먼저 보인다. 원본 유형은 바뀌지 않는다. */
export function TransactionTypeField({ tx, value, onChange, disabled, preview }: {
  tx: TransactionResponse
  value: string
  onChange: (value: string) => void
  disabled: boolean
  preview: ReturnType<typeof useTransactionTypePreview>
}) {
  const options: string[] = TRANSACTION_TYPES
  const original = tx.type_original
  return (
    <div className="flex flex-col gap-2">
      <Field
        label="유형"
        help={<InfoTooltip label="유형" content="원본 유형은 그대로 두고 분석에 쓸 유형만 바꿉니다. 다시 가져와도 고친 유형을 씁니다." />}
        hint={value !== original ? `원본 유형: ${original}` : undefined}
      >
        <Select value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
          {(options.includes(original) ? options : [original, ...options]).map((type) => (
            <option key={type} value={type}>{type}{type === original ? ' (원본)' : ''}</option>
          ))}
        </Select>
      </Field>
      {tx.type_user !== null && value !== original ? (
        <Button type="button" size="sm" variant="outline" className="self-start" disabled={disabled} onClick={() => onChange(original)}>원본 유형으로 되돌리기</Button>
      ) : null}
      {value !== tx.type ? (
        <section aria-label="유형을 바꾸면" aria-live="polite" className="flex flex-col gap-1.5 rounded-md border border-border px-3 py-2.5 text-caption text-text-secondary">
          {preview.data && !preview.isFetching ? <PreviewDetail preview={preview.data} />
            : preview.error && !preview.isFetching ? <ErrorState message={loadErrorMessage(preview.error)} onRetry={() => void preview.refetch()} />
              : <ListSkeleton rows={2} />}
        </section>
      ) : null}
    </div>
  )
}
