import type { LucideIcon } from 'lucide-react'
import { cn } from '../lib/utils'

export interface PickOption<T extends string> { value: T; label: string; ariaLabel?: string; title?: string; icon?: LucideIcon }

/** 붙어 있는 버튼 가운데 하나를 고른다. 정한 값이 없으면 아무것도 눌려 있지 않다. */
export function Pick<T extends string>({ options, value, onChange, label, disabled = false, className }: {
  options: ReadonlyArray<PickOption<T>>
  value: T | null
  onChange: (value: T) => void
  label: string
  disabled?: boolean
  className?: string
}) {
  return (
    <div role="group" aria-label={label} className={cn('inline-flex max-w-full overflow-hidden rounded-md border border-ui-border bg-card', className)}>
      {options.map((option) => {
        const active = option.value === value
        return (
          <button key={option.value} type="button" aria-pressed={active} aria-label={option.ariaLabel} title={option.title} disabled={disabled} onClick={() => onChange(option.value)}
            className={cn('inline-flex min-h-8 items-center gap-1 whitespace-nowrap border-l border-ui-border px-2.5 text-label transition-colors duration-fast first:border-l-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-not-allowed',
              active ? 'bg-accent-bg font-semibold text-accent' : 'hover:bg-bg-hover disabled:bg-muted disabled:text-muted-foreground')}>
            {option.icon ? <option.icon className="size-3.5" aria-hidden="true" /> : null}{option.label}
          </button>
        )
      })}
    </div>
  )
}
