import type { LimitTargetKind, SpendingLimitRevision } from '../../types/spendingLimits'

const ADJUSTABILITY: Record<string, string> = { protected: '보호', adjustable: '조정 가능', undecided: '미정' }

export function limitTargetName(kind: LimitTargetKind, value: string): string {
  if (kind === 'adjustability') return `${ADJUSTABILITY[value] ?? value} 지출 전체`
  return value || '미분류'
}

export interface LimitTarget {
  key: string
  kind: LimitTargetKind
  value: string
  name: string
  latest: SpendingLimitRevision
  previous: SpendingLimitRevision | null
}

export const limitTargetKey = (kind: LimitTargetKind, value: string) => `${kind}:${value}`

/** 대상마다 가장 늦게 시작하는 한도와 그 앞의 한도. 카테고리가 먼저다. */
export function limitTargets(revisions: SpendingLimitRevision[]): LimitTarget[] {
  const groups = new Map<string, SpendingLimitRevision[]>()
  for (const row of revisions) {
    const key = limitTargetKey(row.target_kind, row.target_value)
    groups.set(key, [...(groups.get(key) ?? []), row])
  }
  return [...groups.entries()].map(([key, rows]) => {
    const [latest, previous] = [...rows].sort((left, right) => right.effective_from_period.localeCompare(left.effective_from_period))
    return { key, kind: latest.target_kind, value: latest.target_value, name: limitTargetName(latest.target_kind, latest.target_value), latest, previous: previous ?? null }
  }).sort((left, right) => (left.kind === right.kind ? left.name.localeCompare(right.name, 'ko') : left.kind === 'category' ? -1 : 1))
}
