import { Navigate, useLocation, useParams } from 'react-router-dom'
import { legacyDataTarget } from './legacyRoutes'

/** 북마크해 둔 예전 `/data/*` 주소를 조건 그대로 새 화면으로 보낸다. */
export function LegacyDataRedirect() {
  const { view = 'inbox' } = useParams()
  const { search, hash } = useLocation()
  return <Navigate to={legacyDataTarget(view, search, hash)} replace />
}
