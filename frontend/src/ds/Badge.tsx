import type { ReactNode } from 'react'
import { cn } from '../lib/utils'

/** 바탕색은 살펴봐야 할 예외에만 쓴다. neutral은 바탕 없는 보통 글로 보인다. */
export type BadgeVariant =
  | 'neutral'
  | 'accent'
  | 'income'
  | 'expense'
  | 'transfer'
  | 'warn'
  | 'estimate'

const VARIANT_CLS: Record<BadgeVariant, string> = {
  neutral: 'text-muted-foreground',
  accent: 'text-accent bg-accent-bg',
  income: 'text-income bg-income-bg',
  expense: 'text-expense bg-expense-bg',
  transfer: 'text-transfer bg-transfer-bg',
  warn: 'text-warn bg-warn-bg',
  estimate: 'text-estimate bg-estimate-bg',
}

interface BadgeProps {
  variant?: BadgeVariant
  children: ReactNode
  className?: string
}

export function Badge({ variant = 'neutral', children, className }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 text-micro',
        variant !== 'neutral' && 'rounded-sm px-1.5 py-0.5 font-medium',
        VARIANT_CLS[variant],
        className,
      )}
    >
      {children}
    </span>
  )
}
