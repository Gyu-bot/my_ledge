import { useDataStatus } from '../../hooks/useMetrics'
import { PageHeader } from '../../shell/PageHeader'
import { CategoryDefaultsEditor } from './CategoryDefaultsEditor'
import { RecurringCommitmentsEditor } from './RecurringCommitmentsEditor'

function localToday(): string {
  const now = new Date()
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
}

/** 정리 · 카테고리 기본값 — 카테고리마다 조정 가능성의 기본값을 사람이 정한다. */
export function CategoryDefaultsPage() {
  return <>
    <PageHeader title="카테고리 기본값" lead="거래나 정기 지급 묶음에 따로 정하지 않았으면 이 값을 씁니다." />
    <CategoryDefaultsEditor />
  </>
}

/** 정리 · 정기 지급 묶음 — 되풀이되는 지출을 한 약정으로 묶고 주기와 금액을 정한다. */
export function RecurringCommitmentsPage() {
  const status = useDataStatus()
  // 끝남 여부는 오늘이 아니라 거래 기준일로 본다(기록 분석 원칙).
  const asOf = status.data?.as_of.transaction_as_of ?? localToday()
  return <>
    <PageHeader title="정기 지급 묶음" lead="되풀이되는 지출을 묶고 주기와 금액을 정합니다." />
    <RecurringCommitmentsEditor today={asOf} />
  </>
}
