import type { AssetSnapshotTotals, NetWorthPoint } from '../../types/asset'

export interface SnapshotSlot {
  key: string
  /** 스냅샷 날짜. 스냅샷이 없는 달이면 null */
  date: string | null
  label: string
  net: number | null
  assets: number | null
  debts: number | null
}

export function decimal(value: string | null | undefined): number | null {
  if (value == null) return null
  const parsed = parseFloat(value)
  return Number.isFinite(parsed) ? parsed : null
}

const monthIndex = (date: string) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1
const monthKey = (index: number) => `${Math.floor(index / 12)}-${String(index % 12 + 1).padStart(2, '0')}`

/** 스냅샷마다 한 자리, 스냅샷이 없는 달도 한 자리. 빈 달은 0이나 앞뒤 값으로 채우지 않는다. */
export function snapshotSlots(history: NetWorthPoint[], totals: AssetSnapshotTotals[]): SnapshotSlot[] {
  const byDate = new Map(totals.map((item) => [item.snapshot_date, item]))
  const points = [...history].sort((a, b) => a.snapshot_date.localeCompare(b.snapshot_date))
  const perMonth = new Map<number, number>()
  points.forEach((point) => perMonth.set(monthIndex(point.snapshot_date), (perMonth.get(monthIndex(point.snapshot_date)) ?? 0) + 1))
  return points.flatMap((point, index): SnapshotSlot[] => {
    const date = point.snapshot_date
    const month = monthIndex(date)
    const before = index > 0 ? monthIndex(points[index - 1].snapshot_date) : month
    const gaps = Array.from({ length: Math.max(0, month - before - 1) }, (_, offset): SnapshotSlot => {
      const key = monthKey(before + 1 + offset)
      return { key, date: null, label: `${Number(key.slice(5))}월`, net: null, assets: null, debts: null }
    })
    const total = byDate.get(date)
    const debts = decimal(total?.liability_total)
    return [...gaps, {
      key: date,
      date,
      label: (perMonth.get(month) ?? 0) > 1 ? `${month % 12 + 1}/${Number(date.slice(8, 10))}` : `${month % 12 + 1}월`,
      net: decimal(point.net_worth),
      assets: decimal(total?.asset_total),
      debts: debts == null || debts === 0 ? debts : -debts,
    }]
  })
}

/** 구간 칩에 쓰는 짧은 날짜. 같은 달에 두 번이면 날까지 적는다. */
export function shortDates(dates: string[]): Map<string, string> {
  const count = new Map<string, number>()
  dates.forEach((date) => count.set(date.slice(0, 7), (count.get(date.slice(0, 7)) ?? 0) + 1))
  return new Map(dates.map((date) => [date, (count.get(date.slice(0, 7)) ?? 0) > 1 ? `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}` : `${Number(date.slice(5, 7))}월`]))
}
