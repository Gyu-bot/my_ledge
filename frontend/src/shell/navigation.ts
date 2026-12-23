import type { ComponentType } from 'react'
import { ChartColumn, Database, House, ListChecks, ReceiptText, Repeat, Scale, SlidersHorizontal } from 'lucide-react'

export interface NavItem {
  path: string
  label: string
  Icon: ComponentType<{ className?: string }>
  exact?: boolean
}

export const MAIN_NAV: NavItem[] = [
  { path: '/', label: '홈', Icon: House, exact: true },
  { path: '/analysis', label: '지출 분석', Icon: ChartColumn },
  { path: '/net-worth', label: '자산·부채', Icon: Scale },
  { path: '/commitments', label: '약정', Icon: Repeat },
  { path: '/ledger', label: '거래 원장', Icon: ReceiptText },
  { path: '/cleanup', label: '정리', Icon: ListChecks },
  { path: '/records', label: '자료', Icon: Database },
  { path: '/settings', label: '설정', Icon: SlidersHorizontal },
]

export function isNavActive(item: NavItem, pathname: string): boolean {
  if (item.exact) return pathname === item.path
  return pathname === item.path || pathname.startsWith(`${item.path}/`)
}

export interface SectionDefinition {
  path: string
  title: string
  lead: string
  views: ReadonlyArray<{ slug: string; label: string }>
}

/** 하위 화면이 있는 세 메뉴. 첫 화면이 그 메뉴의 기본 화면이다. */
export const SECTIONS = {
  cleanup: {
    path: '/cleanup', title: '정리', lead: '가져온 거래에 사람이 정해야 하는 것만 모았습니다.',
    views: [
      { slug: 'inbox', label: '지출 분류' }, { slug: 'defaults', label: '카테고리 기본값' },
      { slug: 'recurring', label: '정기 지급 묶음' }, { slug: 'transfers', label: '이체 목적' },
      { slug: 'one-off', label: '일회성 지출' }, { slug: 'loans', label: '대출 연결' },
      { slug: 'installments', label: '할부 연결' }, { slug: 'assets', label: '자산 정보' },
    ],
  },
  records: {
    path: '/records', title: '자료', lead: '무엇이 언제까지 기록됐는지 보고, 새 자료를 가져옵니다.',
    views: [{ slug: 'status', label: '자료 현황' }, { slug: 'import', label: '가져오기' }, { slug: 'reference', label: '데이터 사전' }],
  },
  settings: {
    path: '/settings', title: '설정', lead: '비교 기준과 규칙을 정합니다.',
    views: [
      { slug: 'limits', label: '한도와 목표' }, { slug: 'income', label: '들어올 돈' }, { slug: 'rules', label: '규칙' },
      { slug: 'basis', label: '분석 기준' }, { slug: 'investments', label: '투자 출처' },
    ],
  },
} as const satisfies Record<string, SectionDefinition>
