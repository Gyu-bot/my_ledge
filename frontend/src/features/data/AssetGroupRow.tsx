import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { ChartNoAxesCombined } from 'lucide-react'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle, AlertDialogTrigger } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { InfoTooltip } from '../../components/ui/info-tooltip'
import { Field, Select } from '../../ds/Field'
import { formatNetWon } from '../../ds/format'
import { Gap, ItemTitle } from '../../ds/layout'
import type { AssetLiquidityPatchRequest, AssetSnapshotItemResponse, LiquidityTier, TossAssetGroup } from '../../types/asset'
import { writeErrorMessage } from '../analysis/text'
import { cashDecisionText } from '../assets/cashDecisionText'
import { displayTier } from '../assets/liquidityTier'
import { CASH_CHOICES, TIER_CHOICES, tierLabel, type CashChoice } from './assetChoices'

interface Draft { tier?: LiquidityTier | ''; cash?: CashChoice }

function toPatch(draft: Draft): AssetLiquidityPatchRequest {
  return {
    ...(draft.tier !== undefined ? { liquidity_tier: draft.tier || null } : {}),
    ...(draft.cash !== undefined ? { is_cash_equivalent: draft.cash === 'automatic' ? null : draft.cash === 'include' } : {}),
  }
}

/** 같은 기준일에 서버가 하나로 묶어 준 토스증권 종목. 한꺼번에 정할 때는 한 번 더 확인한다. */
export function AssetGroupRow({ group, members, disabled, expanded, onToggle, onSave, children }: {
  group: TossAssetGroup
  members: AssetSnapshotItemResponse[]
  disabled: boolean
  expanded: boolean
  onToggle: () => void
  onSave: (changes: AssetLiquidityPatchRequest) => Promise<void>
  children: (editing: boolean) => ReactNode
}) {
  const [draft, setDraft] = useState<Draft | null>(null)
  const same = (value: (asset: AssetSnapshotItemResponse) => string) => members.every((asset) => value(asset) === value(members[0])) ? value(members[0]) : '섞여 있음'
  const missing = members.filter((asset) => !displayTier(asset.liquidity_tier)).length
  const changes = toPatch(draft ?? {})
  const changed = members.some((asset) =>
    (changes.liquidity_tier !== undefined && displayTier(asset.liquidity_tier) !== changes.liquidity_tier) ||
    (changes.is_cash_equivalent !== undefined && asset.is_cash_equivalent !== changes.is_cash_equivalent))
  const canApply = !disabled && changed

  async function apply() {
    if (!canApply) return
    try {
      await onSave(changes)
      setDraft(null)
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('409')) {
        setDraft(null)
        toast.error('토스증권 내역이 바뀌었습니다. 최신 종목과 설정을 확인한 뒤 다시 고르세요.')
      } else toast.error('저장하지 못했습니다', { description: writeErrorMessage(error) })
    }
  }

  return (
    <li className="border-t border-ui-border first:border-t-0">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 px-4 py-3 md:px-[18px]">
        <ItemTitle icon={ChartNoAxesCombined} className="flex-1 basis-56"
          title={<span className="inline-flex items-center gap-1">토스증권<InfoTooltip label="토스증권 묶음" content="같은 기준일의 뱅크샐러드 자산과 토스증권 투자 내역에서 상품명과 평가액이 하나씩 일치하는 종목입니다." /></span>}
          sub={<><span className="tnum">{members.length}종목<Gap />{formatNetWon(Number(group.amount))}</span>{missing > 0 ? <span className="text-warn"><Gap />! 쓸 수 있는 때 미정 {missing}종목</span> : null}</>} />
        <p className="text-caption text-muted-foreground">쓸 수 있는 때 {same((asset) => tierLabel(displayTier(asset.liquidity_tier)))}<Gap />비상금 계산 {same(cashDecisionText)}</p>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" aria-expanded={expanded} onClick={onToggle}>{expanded ? '종목 접기' : '종목 펼치기'}</Button>
          {draft ? null : <Button variant="outline" size="sm" disabled={disabled} onClick={() => setDraft({})}>한꺼번에 정하기</Button>}
        </div>
      </div>
      {draft ? (
        <div className="flex flex-wrap items-end gap-3 border-t border-ui-border bg-bg-side px-4 py-3 md:px-[18px]">
          <Field label="쓸 수 있는 때">
            <Select aria-label="토스증권 전체 쓸 수 있는 때" disabled={disabled} value={draft.tier ?? 'keep'} onChange={({ target: { value } }) => setDraft({ ...draft, tier: value === 'keep' ? undefined : value as LiquidityTier | '' })}>
              <option value="keep">그대로 두기</option><option value="">미정</option>
              {TIER_CHOICES.map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
            </Select>
          </Field>
          <Field label="비상금 계산">
            <Select aria-label="토스증권 전체 비상금 계산" disabled={disabled} value={draft.cash ?? 'keep'} onChange={({ target: { value } }) => setDraft({ ...draft, cash: value === 'keep' ? undefined : value as CashChoice })}>
              <option value="keep">그대로 두기</option>
              {CASH_CHOICES.map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
            </Select>
          </Field>
          <Button variant="ghost" disabled={disabled} onClick={() => setDraft(null)}>취소</Button>
          <AlertDialog>
            <AlertDialogTrigger asChild><Button disabled={!canApply}>모두 저장</Button></AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogTitle className="font-semibold">토스증권 {members.length}종목 한꺼번에 바꾸기</AlertDialogTitle>
              <AlertDialogDescription className="text-sm text-muted-foreground">
                {group.snapshot_date} 기준으로 묶인 모든 종목에 적용합니다.<br />
                쓸 수 있는 때<Gap />{draft.tier === undefined ? '그대로 두기' : tierLabel(draft.tier || null)}<br />
                비상금 계산<Gap />{CASH_CHOICES.find((choice) => choice.value === draft.cash)?.label ?? '그대로 두기'}
              </AlertDialogDescription>
              <div className="flex justify-end gap-2">
                <AlertDialogCancel asChild><Button variant="outline">취소</Button></AlertDialogCancel>
                <AlertDialogAction asChild><Button disabled={!canApply} onClick={() => void apply()}>바꾸기</Button></AlertDialogAction>
              </div>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      ) : null}
      {expanded ? <ul aria-label="토스증권 종목" className="border-t border-ui-border bg-bg-side">{children(draft !== null)}</ul> : null}
    </li>
  )
}
