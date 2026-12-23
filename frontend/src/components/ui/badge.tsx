import type { HTMLAttributes } from 'react'
import { cn } from '../../lib/utils'

const variants = { default: 'bg-secondary text-secondary-foreground', outline: 'border border-ui-border', warn: 'bg-warn-bg text-warn', accent: 'bg-accent-bg text-accent', estimate: 'bg-estimate-bg text-estimate' }
export function Badge({ variant = 'default', className, ...props }: HTMLAttributes<HTMLSpanElement> & { variant?: keyof typeof variants }) {
  return <span className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-sm px-1.5 py-0.5 text-micro font-medium', variants[variant], className)} {...props} />
}
