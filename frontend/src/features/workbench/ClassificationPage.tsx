import { Navigate, useSearchParams } from 'react-router-dom'
import { PageHeader } from '../../shell/PageHeader'
import { ClassificationQueue } from './ClassificationQueue'

/** 정리 · 지출 분류 — 조정 가능성이 미정인 지출. 대출 연결 후보는 대출 연결 화면이 맡는다. */
export function ClassificationPage() {
  const [searchParams] = useSearchParams()
  if (searchParams.get('tab') === 'loan') return <Navigate to="/cleanup/loans" replace />
  return (
    <>
      <PageHeader title="지출 분류" />
      <ClassificationQueue />
    </>
  )
}
