import type { AssetSnapshotItemResponse } from '../../types/asset'

const BASIS = {
  manual: '직접 지정',
  liquidity_tier: '유동성 등급',
  asset_category: '자산 종류',
  product_name: '상품명',
  locked_name: '현금화 제한 명칭',
  excluded_amount: '집계 대상 외',
  immediate_with_manual_exclusion: '즉시 사용 등급 우선 · 직접 제외와 충돌',
  unknown: '판단 근거 부족',
} satisfies Record<AssetSnapshotItemResponse['cash_equivalent_basis'], string>

export function cashDecisionText(asset: AssetSnapshotItemResponse) {
  const value = asset.cash_equivalent_effective
  const basis = asset.cash_equivalent_basis
  if (value == null) return '판단 보류 · 근거 부족'
  const action = value ? '포함' : '제외'
  const auto = asset.is_cash_equivalent == null && basis !== 'excluded_amount'
  return `${auto ? '자동 ' : ''}${action} · ${BASIS[basis]}`
}
