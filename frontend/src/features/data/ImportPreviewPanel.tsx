import { useState } from 'react'
import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { Badge } from '../../ds/Badge'
import { Gap, CellTips, Panel } from '../../ds/layout'
import { formatSignedWon } from '../../ds/format'
import { cn } from '../../lib/utils'
import type { UploadPreviewChange, UploadPreviewResponse } from '../../types/upload'
import { formatDateKo } from '../analysis/periods'
import { canApplyChange, changeKey } from './importPreviewModel'
import { CHANGE_TEXT, fieldChangeText, keptFieldsText, previewCounts } from './importPreviewText'

const FIRST_ROWS = 10

interface ImportPreviewPanelProps {
  preview: UploadPreviewResponse
  selectedKeys: ReadonlySet<string>
  pending: boolean
  hasWrite: boolean
  onToggle: (key: string) => void
  onApply: () => void
  onCancel: () => void
}

/** 반영하기 전에 무엇이 어떻게 바뀌는지 보고 고른다. */
export function ImportPreviewPanel({ preview, selectedKeys, pending, hasWrite, onToggle, onApply, onCancel }: ImportPreviewPanelProps) {
  const all = [...preview.safe_changes, ...preview.review_required_changes]
  const selected = all.filter((change) => selectedKeys.has(changeKey(change))).length
  const counts = previewCounts(preview.summary.change_type_counts)
  const parts = [
    { label: '새 거래', value: counts.added, color: 'var(--ds-chart-income)' },
    { label: '이미 있는 거래', value: counts.same, color: 'var(--ds-border-strong)' },
    { label: '내용이 달라진 거래', value: counts.changed, color: 'var(--ds-accent-fg)' },
    { label: '사라진 거래', value: counts.missing, color: 'var(--ds-warn-fg)' },
    { label: '여기서 넣을 수 없는 거래', value: counts.manual, color: 'var(--ds-text-muted)' },
  ].filter((part, index) => index < 4 || part.value > 0)
  // 같은 거래는 볼 것이 없으므로 맨 아래로 보낸다.
  const safe = [...preview.safe_changes].sort((a, b) => Number(a.change_type === 'unchanged') - Number(b.change_type === 'unchanged'))

  return (
    <div className="grid min-w-0 gap-4">
      <div>
        <h4 className="text-label font-semibold">바뀌는 내용</h4>
        <p className="break-all text-caption text-muted-foreground">{preview.filename}<Gap />스냅샷 날짜 {formatDateKo(preview.snapshot_date)}<Gap />파일의 거래 {preview.summary.parsed_transaction_count.toLocaleString('ko-KR')}건</p>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 md:grid-cols-[repeat(auto-fit,minmax(130px,1fr))]">
        {parts.map((part) => (
          <div key={part.label}>
            <dt className="flex items-center gap-1.5 text-caption text-muted-foreground"><span aria-hidden="true" className="size-2.5 shrink-0 rounded-[3px]" style={{ background: part.color }} />{part.label}</dt>
            <dd className="tnum text-title font-medium">{part.value.toLocaleString('ko-KR')}<small className="text-label">건</small></dd>
          </div>
        ))}
      </dl>
      <CellTips><div aria-hidden="true" className="flex h-3.5 gap-0.5 overflow-hidden rounded-md">
        {parts.filter((part) => part.value > 0).map((part) => <i key={part.label} data-tip={`${part.label} ${part.value}건`} className="min-w-1.5 rounded-[3px]" style={{ flex: `${part.value} 0 0`, background: part.color }} />)}
      </div></CellTips>

      <ChangeList title="바로 넣어도 되는 변경" note="미리 골라 두었습니다. 넣지 않을 것은 표시를 지우세요." changes={safe} selectedKeys={selectedKeys} onToggle={onToggle} />
      <ChangeList title="보고 정할 변경" note="넣을 것만 직접 고르세요." changes={preview.review_required_changes} selectedKeys={selectedKeys} onToggle={onToggle} />

      <p className="text-caption text-muted-foreground">직접 고친 분류와 메모는 바뀌지 않습니다. 대출의 추정값은 반영한 뒤 대출 연결에서 확인하세요.</p>
      <div className="flex flex-wrap gap-2">
        <Button disabled={!hasWrite || pending || selected === 0} onClick={onApply}>{pending ? '반영하는 중…' : `고른 ${selected.toLocaleString('ko-KR')}건 반영`}</Button>
        <Button variant="outline" disabled={pending} onClick={onCancel}>취소</Button>
      </div>
    </div>
  )
}

function ChangeList({ title, note, changes, selectedKeys, onToggle }: {
  title: string
  note: string
  changes: readonly UploadPreviewChange[]
  selectedKeys: ReadonlySet<string>
  onToggle: (key: string) => void
}) {
  const [open, setOpen] = useState(false)
  if (changes.length === 0) return null
  const shown = open ? changes : changes.slice(0, FIRST_ROWS)
  return (
    <section aria-label={title} className="grid min-w-0 gap-2">
      <div><h4 className="text-label font-semibold">{title} <span className="tnum font-normal text-muted-foreground">{changes.length.toLocaleString('ko-KR')}건</span></h4><p className="text-caption text-muted-foreground">{note}</p></div>
      <Panel>
        <ul>{shown.map((change) => <ChangeRow key={changeKey(change)} change={change} checked={selectedKeys.has(changeKey(change))} onToggle={onToggle} />)}</ul>
        {changes.length > FIRST_ROWS ? <div className="border-t border-ui-border px-4 py-2"><Button size="sm" variant="outline" aria-expanded={open} onClick={() => setOpen((value) => !value)}>{open ? '접기' : `나머지 ${(changes.length - FIRST_ROWS).toLocaleString('ko-KR')}건 보기`}</Button></div> : null}
      </Panel>
    </section>
  )
}

function ChangeRow({ change, checked, onToggle }: { change: UploadPreviewChange; checked: boolean; onToggle: (key: string) => void }) {
  const row = change.incoming_source ?? change.existing_source
  const text = CHANGE_TEXT[change.change_type]
  const usable = canApplyChange(change)
  const details = [...change.field_changes.map(fieldChangeText), text.detail, keptFieldsText(change)].filter(Boolean)
  const name = row?.description ?? '내용 없음'
  return (
    <li className="border-t border-ui-border first:border-t-0">
      <label className={cn('grid grid-cols-[18px_minmax(0,1fr)_auto] items-start gap-x-3 px-4 py-2.5 md:grid-cols-[18px_86px_minmax(0,1fr)_auto]', usable ? 'cursor-pointer hover:bg-bg-hover' : 'cursor-default')}>
        <Checkbox className="mt-0.5" checked={usable && checked} disabled={!usable} aria-label={`${name}${row ? ` ${formatDateKo(row.date)}` : ''} ${text.label.replace('! ', '')} 고르기`} onCheckedChange={() => onToggle(changeKey(change))} />
        <span className="col-start-2 md:col-start-auto"><Badge variant={text.variant}>{text.label}</Badge></span>
        <span className="col-start-2 min-w-0 break-words text-label md:col-start-auto">{name}
          <span className="tnum block text-caption text-muted-foreground">{row ? [formatDateKo(row.date), row.payment_method].filter(Boolean).join(', ') : null}</span>
          {details.map((detail) => <span key={detail} className="tnum block text-caption text-muted-foreground">{detail}</span>)}
        </span>
        <span className="tnum col-start-3 row-start-1 text-right text-label font-semibold md:col-start-auto md:row-start-auto">{row ? formatSignedWon(row.amount) : null}</span>
      </label>
    </li>
  )
}
