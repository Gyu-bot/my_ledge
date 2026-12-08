import type { ComponentType } from 'react'
import { BarChart2, House, Repeat, Scale, Wrench } from 'lucide-react'

export interface NavItem {
  path: string
  label: string
  Icon: ComponentType<{ className?: string }>
  exact?: boolean
}

export const MAIN_NAV: NavItem[] = [
  { path: '/', label: '홈', Icon: House, exact: true },
  { path: '/analysis', label: '지출 분석', Icon: BarChart2 },
  { path: '/net-worth', label: '자산·부채', Icon: Scale },
  { path: '/commitments', label: '약정', Icon: Repeat },
  { path: '/data', label: '거래·데이터', Icon: Wrench },
]

export function isNavActive(item: NavItem, pathname: string): boolean {
  if (item.exact) return pathname === item.path
  return pathname === item.path || pathname.startsWith(`${item.path}/`)
}
