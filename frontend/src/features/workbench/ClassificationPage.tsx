import { Navigate, useSearchParams } from 'react-router-dom'
import { PageHeader } from '../../shell/PageHeader'
import { ClassificationQueue } from './ClassificationQueue'

/** 정리 · 지출 분류 — 조정 가능성이 미정인 지출. 대출 연결 후보는 대출 연결 화면이 맡는다. */
export function ClassificationPage() {
  const [searchParams] = useSearchParams()
  if (searchParams.get('tab') === 'loan') return <Navigate to="/cleanup/loans" replace />
  return (
    <>
      <PageHeader title="지출 분류" lead="보호인지 조정 가능인지 아직 정하지 않은 지출입니다." help="카테고리 기본값과 정기 지급 묶음은 왼쪽 메뉴의 두 화면에서 확인하고 고칩니다." />
      <ClassificationQueue />
    </>
  )
}
