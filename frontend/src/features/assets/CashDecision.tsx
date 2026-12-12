import type { AssetSnapshotItemResponse } from '../../types/asset'
import { cashDecisionText } from './cashDecisionText'

export function CashDecision({ asset, editing }: { asset: AssetSnapshotItemResponse; editing: boolean }) {
  const warn = asset.cash_equivalent_effective == null || asset.cash_equivalent_basis === 'immediate_with_manual_exclusion'
  return (
    <span className={warn ? 'text-caption text-warn' : 'text-caption text-muted-foreground'}>
      {editing ? '저장된 ' : ''}현금성 {cashDecisionText(asset)}
    </span>
  )
}
