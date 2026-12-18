import { formatWon } from '../../ds/format'
import type { ProjectionLeftOutComponent } from '../../types/incomeProjection'

const COMPONENT_NAMES: Record<ProjectionLeftOutComponent['component'], string> = {
  income_source: '수입 출처',
  loan: '대출',
  installment: '할부',
  recurring: '정기 지급',
  variable: '그 밖의 지출',
}

export function leftOutName(item: ProjectionLeftOutComponent): string {
  return item.name ?? COMPONENT_NAMES[item.component]
}

/** T085: 빠진 조각의 크기와 방향. 색이 아니라 부호와 말로 구분한다. */
export function leftOutSizeText(item: ProjectionLeftOutComponent): string | null {
  if (!item.net_effect) return null
  const direction = item.net_effect === 'raises_net' ? '월말 값 올라감' : item.net_effect === 'lowers_net' ? '월말 값 내려감' : '변화 없음'
  if (item.approx_amount == null) return `반영 시 ${direction} · 크기를 가늠할 근거 없음`
  if (item.net_effect === 'no_change') return '반영해도 남은 금액 0원 · 변화 없음'
  const sign = item.net_effect === 'raises_net' ? '+' : '−'
  return `반영 시 약 ${sign}${formatWon(item.approx_amount)} · ${direction}`
}
