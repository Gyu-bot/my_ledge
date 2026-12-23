/** 눈금을 1·2·2.5·5 단위로 맞춘다. 0은 언제나 범위에 들어간다. */
export function niceTicks(min: number, max: number, count = 4): number[] {
  const low = Math.min(0, min)
  const high = Math.max(0, max)
  if (low === high) return [0]
  const raw = (high - low) / count
  const power = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((unit) => unit * power).find((unit) => unit >= raw) ?? raw
  const ticks: number[] = []
  for (let value = Math.floor(low / step); value <= Math.ceil(high / step); value += 1) ticks.push(Math.round(value * step))
  return ticks
}

/** 0에서 시작하지 않는 선 그래프용 눈금. 값이 모두 들어가는 가장 가까운 눈금까지 넓힌다. */
export function niceRange(min: number, max: number, count = 4): number[] {
  const raw = Math.max((max - min) / count, Math.abs(max) * 0.002, 1)
  const power = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((unit) => unit * power).find((unit) => unit >= raw) ?? raw
  const low = Math.floor(min / step)
  const high = Math.max(Math.ceil(max / step), low + 1)
  return Array.from({ length: high - low + 1 }, (_, index) => Math.round((low + index) * step))
}

/** 축 글: 2,000,000 → "200만", 100,000,000 → "1억" */
export function axisWon(value: number): string {
  if (value === 0) return '0'
  const abs = Math.abs(value)
  const sign = value < 0 ? '-' : ''
  if (abs >= 100_000_000) return `${sign}${Number((abs / 100_000_000).toFixed(1)).toLocaleString('ko-KR')}억`
  if (abs >= 10_000) return `${sign}${Number((abs / 10_000).toFixed(1)).toLocaleString('ko-KR')}만`
  return `${sign}${abs.toLocaleString('ko-KR')}`
}
