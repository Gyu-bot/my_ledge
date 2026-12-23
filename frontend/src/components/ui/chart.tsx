import { createContext, useContext, type ComponentProps, type CSSProperties } from 'react'
import { Legend, ResponsiveContainer, Tooltip } from 'recharts'
import type { TooltipContentProps } from 'recharts'
import { cn } from '../../lib/utils'
import { Gap } from '../../ds/layout'

export type ChartConfig = Record<string, { label: string; color: string }>
const Context = createContext<ChartConfig>({})
export const ChartTooltip = Tooltip
export const ChartLegend = Legend

export function ChartContainer({ config, children, className }: { config: ChartConfig; children: ComponentProps<typeof ResponsiveContainer>['children']; className?: string }) {
  const style = Object.fromEntries(Object.entries(config).map(([key, item]) => [`--color-${key}`, item.color])) as CSSProperties
  return <Context.Provider value={config}><div className={cn('h-64 min-w-0 text-xs [&_.recharts-cartesian-axis-tick-value]:fill-muted-foreground', className)} style={style} aria-hidden="true"><ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={{ width: 320, height: 240 }}>{children}</ResponsiveContainer></div></Context.Provider>
}

export function ChartTooltipContent({ active, label, payload, formatValue }: Partial<TooltipContentProps<number, string>> & { formatValue?: (value: number, key: string) => string }) {
  const config = useContext(Context)
  if (!active || !payload?.length) return null
  return <div className="tnum rounded-md bg-foreground px-2.5 py-1.5 text-caption text-background"><p className="font-semibold">{label}</p>{payload.map((item, i) => {
    const key = String(item.dataKey ?? item.name ?? i)
    return <p key={key}>{config[key]?.label ?? item.name}<Gap />{typeof item.value === 'number' ? (formatValue?.(item.value, key) ?? item.value.toLocaleString('ko-KR')) : '자료 없음'}</p>
  })}</div>
}

export function ChartLegendContent({ keys }: { keys?: string[] }) {
  const config = useContext(Context)
  return <ul className="flex flex-wrap gap-x-4 gap-y-1 text-caption text-muted-foreground">{(keys ?? Object.keys(config)).map((key) => {
    const item = config[key]
    return item && <li key={key} className="flex items-center gap-1.5"><span className="size-2.5 rounded-[3px]" style={{ background: item.color }} />{item.label}</li>
  })}</ul>
}
