import type { HTMLAttributes } from 'react'
import { cn } from '../../lib/utils'

/** 바탕색은 살펴봐야 할 예외에만 쓴다. default는 바탕 없는 보통 글로 보인다. */
const variants = { default: 'text-muted-foreground', warn: 'bg-warn-bg text-warn', accent: 'bg-accent-bg text-accent', estimate: 'bg-estimate-bg text-estimate' }
export function Badge({ variant = 'default', className, ...props }: HTMLAttributes<HTMLSpanElement> & { variant?: keyof typeof variants }) {
  return <span className={cn('inline-flex items-center gap-1 whitespace-nowrap text-micro', variant !== 'default' && 'rounded-sm px-1.5 py-0.5 font-medium', variants[variant], className)} {...props} />
}
