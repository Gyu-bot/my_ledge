// 화면 뼈대 — docs/frontend-design-tokens.md "화면 뼈대"
import { Fragment, useId, useRef, useState, type HTMLAttributes, type PointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { LucideIcon } from 'lucide-react'
import { InfoTooltip } from '../components/ui/info-tooltip'
import { cn } from '../lib/utils'
import { CELL_CLASS, type CellTone } from './cells'
import { formatNetWon } from './format'
import { WAITING_FIGURE } from './waitingFigure'

/** 화면 전체 묶음. 구역 사이 간격을 한곳에서 정한다. */
export function PageBody({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('grid min-w-0 gap-7 md:gap-8 xl:gap-9 [&>*]:min-w-0', className)} {...props} />
}

export interface Figure {
  label: string
  value: ReactNode
  note?: ReactNode
  help?: ReactNode
  tone?: 'default' | 'estimate' | 'warn'
}

/** 요약 숫자를 기다리는 동안의 같은 높이 자리. */
export function FiguresSkeleton({ labels }: { labels: string[] }) {
  return <div role="status" aria-label="불러오는 중"><Figures items={labels.map((label) => ({ label, ...WAITING_FIGURE }))} /></div>
}

/** 화면 맨 위 요약 숫자 한 줄. 카드로 감싸지 않는다. */
export function Figures({ items, label, className }: { items: Figure[]; label?: string; className?: string }) {
  return (
    <dl aria-label={label} className={cn('flex flex-col gap-3 border-y border-ui-border py-4 md:flex-row md:flex-wrap md:gap-x-11 md:gap-y-4', className)}>
      {items.map((item) => (
        <div key={item.label} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 md:block">
          <dt className="flex min-h-6 items-center gap-0.5 text-caption text-muted-foreground">{item.label}<InfoTooltip label={item.label} content={item.help} /></dt>
          <dd className={cn('tnum col-start-2 row-span-2 row-start-1 text-right text-title font-medium md:text-left md:text-kpi',
            item.tone === 'estimate' && 'text-estimate', item.tone === 'warn' && 'text-warn')}>{item.value}</dd>
          {item.note ? <dd className="tnum text-caption text-muted-foreground">{item.note}</dd> : null}
        </div>
      ))}
    </dl>
  )
}

/** 나란히 놓인 두 구역의 제목 줄 높이를 맞춰 카드 윗선이 어긋나지 않게 한다. */
export const PAIRED_SECTIONS = '[&>*]:min-w-0 lg:[&>section>:first-child]:min-h-9'

/** 제목·한 줄 설명·오른쪽 조작을 가진 구역. */
export function Section({ title, description, action, help, level = 2, children, className }: {
  title: string
  description?: ReactNode
  action?: ReactNode
  help?: ReactNode
  level?: 2 | 3
  children: ReactNode
  className?: string
}) {
  const id = useId()
  const Heading = level === 2 ? 'h2' : 'h3'
  return (
    <section aria-labelledby={id} className={cn('grid min-w-0 gap-3.5 [&>*]:min-w-0', className)}>
      <div className="flex flex-wrap items-end justify-between gap-x-5 gap-y-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1"><Heading id={id} className={level === 2 ? 'text-title' : 'text-section'}>{title}</Heading><InfoTooltip label={title} content={help} /></div>
          {description ? <div className="text-caption text-muted-foreground">{description}</div> : null}
        </div>
        {action ? <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">{action}</div> : null}
      </div>
      {children}
    </section>
  )
}

export function Panel({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('min-w-0 overflow-hidden rounded-lg border border-ui-border bg-card', className)} {...props} />
}

export function IconCircle({ icon: Icon, className }: { icon: LucideIcon; className?: string }) {
  return <span aria-hidden="true" className={cn('grid size-9 shrink-0 place-items-center rounded-full bg-muted', className)}><Icon className="size-[17px]" strokeWidth={1.7} /></span>
}

export interface ChipOption<T extends string> { value: T; label: string; count?: number; ariaLabel?: string; icon?: LucideIcon }

/** 하나만 고르는 칩 줄. 건수를 함께 보인다. */
export function Chips<T extends string>({ options, value, onChange, label, className }: {
  options: Array<ChipOption<T>>
  value: T
  onChange: (value: T) => void
  label: string
  className?: string
}) {
  return (
    <div role="group" aria-label={label} className={cn('flex flex-wrap gap-1.5', className)}>
      {options.map((option) => {
        const active = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            aria-label={option.ariaLabel}
            onClick={() => onChange(option.value)}
            className={cn('inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-label transition-colors duration-fast',
              active ? 'border-transparent bg-accent-bg text-accent' : 'border-ui-border bg-card hover:bg-bg-hover')}
          >
            {option.icon ? <option.icon className="size-3.5" aria-hidden="true" /> : null}
            {option.label}
            {option.count != null ? <span className={cn('tnum text-micro', active ? 'text-accent' : 'text-muted-foreground')}>{option.count.toLocaleString('ko-KR')}</span> : null}
          </button>
        )
      })}
    </div>
  )
}

export function Notice({ tone = 'warn', className, ...props }: HTMLAttributes<HTMLDivElement> & { tone?: 'warn' | 'plain' }) {
  return <div className={cn('rounded-md px-3.5 py-2.5 text-label', tone === 'warn' ? 'bg-warn-bg text-warn' : 'bg-muted text-text-secondary', className)} {...props} />
}

export function Legend({ items, className }: { items: Array<{ tone: CellTone; label: string }>; className?: string }) {
  return (
    <ul aria-label="칸 색 설명" className={cn('flex flex-wrap gap-x-4 gap-y-1 text-caption text-muted-foreground', className)}>
      {items.map((item) => <li key={item.tone} className="inline-flex items-center gap-1.5"><i aria-hidden="true" className={cn('h-3 w-3.5 rounded-[3px]', CELL_CLASS[item.tone])} />{item.label}</li>)}
    </ul>
  )
}

/** 그래프 색 설명. 항목은 [색, 이름]. */
export function SwatchLegend({ items, label }: { items: Array<[string, string]>; label: string }) {
  return <ul aria-label={label} className="flex flex-wrap gap-x-4 gap-y-1 text-caption text-muted-foreground">
    {items.map(([color, name]) => <li key={name} className="flex items-center gap-1.5"><span aria-hidden="true" className="size-2.5 shrink-0 rounded-[3px]" style={{ background: color }} />{name}</li>)}
  </ul>
}

/** 작은 칸 여러 개에 하나의 말풍선을 쓴다. 안쪽 요소의 data-tip 글을 보인다. */
export function CellTips({ children, className }: { children: ReactNode; className?: string }) {
  const [tip, setTip] = useState<{ text: string; x: number; y: number } | null>(null)
  const last = useRef<Element | null>(null)
  const show = (event: PointerEvent<HTMLDivElement>) => {
    const target = event.target instanceof Element ? event.target.closest('[data-tip]') : null
    if (target === last.current) return
    last.current = target
    const text = target?.getAttribute('data-tip')
    if (!target || !text) return setTip(null)
    const box = target.getBoundingClientRect()
    setTip({ text, x: Math.min(Math.max(box.left + box.width / 2, 96), window.innerWidth - 96), y: box.top - 7 })
  }
  const hide = () => { last.current = null; setTip(null) }
  return (
    <div className={className} onPointerOver={show} onPointerLeave={hide}>
      {children}
      {tip ? createPortal(
        <div aria-hidden="true" className="pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-md bg-foreground px-2 py-1 text-caption text-background" style={{ left: tip.x, top: tip.y }}>{tip.text}</div>,
        document.body,
      ) : null}
    </div>
  )
}

export interface SharePart { label: string; amount: number; color: string }

/** 전체를 100%로 본 가로 막대. 비율과 금액은 옆이나 아래의 글로 함께 보인다. */
export function ShareBar({ parts, className }: { parts: SharePart[]; className?: string }) {
  return (
    <CellTips><div aria-hidden="true" className={cn('flex h-8 gap-0.5 overflow-hidden', className)}>
      {parts.filter((part) => part.amount > 0).map((part) => <i key={part.label} data-tip={`${part.label} ${formatNetWon(part.amount)}`} className="min-w-1" style={{ flex: `${part.amount} 0 0`, background: part.color }} />)}
    </div></CellTips>
  )
}

export interface StripCell { key: string; tone: CellTone; text: string }

/** 달마다 한 칸인 줄. 칸의 뜻은 말풍선과 label 문장으로 함께 전한다. */
export function CellStrip({ cells, label, className }: { cells: StripCell[]; label: string; className?: string }) {
  return (
    <CellTips>
      <div role="img" aria-label={label} className={cn('grid gap-[3px]', className)} style={{ gridTemplateColumns: `repeat(${cells.length}, minmax(0, 1fr))` }}>
        {cells.map((cell) => <i key={cell.key} data-tone={cell.tone} data-tip={cell.text} className={cn('h-4 rounded-[3px]', CELL_CLASS[cell.tone])} />)}
      </div>
    </CellTips>
  )
}

/** 한 줄에 나란히 놓은 사실 사이의 간격. 기호를 쓰지 않으며, 줄이 바뀌면 사라진다. */
export function Gap() {
  return <span className="[word-spacing:0.55em]">{' '}</span>
}

/** 한 줄에 놓는 짧은 사실들. 비어 있는 값은 건너뛴다. */
export function Meta({ parts }: { parts: ReactNode[] }) {
  const shown = parts.filter((part) => part != null && part !== false && part !== '')
  return <>{shown.map((part, index) => <Fragment key={index}>{index > 0 ? <Gap /> : null}{part}</Fragment>)}</>
}

/** 이름 앞에 동그란 아이콘을 둔 항목 머리. */
export function ItemTitle({ icon, title, sub, className }: { icon: LucideIcon; title: ReactNode; sub?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex min-w-0 items-center gap-3', className)}>
      <IconCircle icon={icon} />
      <div className="min-w-0">
        <div className="break-words text-label font-semibold">{title}</div>
        {sub ? <div className="text-caption text-muted-foreground">{sub}</div> : null}
      </div>
    </div>
  )
}
