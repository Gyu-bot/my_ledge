import type { HTMLAttributes } from 'react'
import { cn } from '../../lib/utils'

const variants = { default: 'bg-secondary text-secondary-foreground', outline: 'border border-ui-border', warn: 'border border-warn-border bg-warn-bg text-warn', accent: 'border border-accent-border bg-accent-bg text-accent' }
export function Badge({ variant = 'default', className, ...props }: HTMLAttributes<HTMLSpanElement> & { variant?: keyof typeof variants }) {
  return <span className={cn('inline-flex rounded-full px-2 py-0.5 text-xs font-medium', variants[variant], className)} {...props} />
}
