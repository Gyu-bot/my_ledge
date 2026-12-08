import * as Primitive from '@radix-ui/react-switch'
import type { ComponentPropsWithoutRef } from 'react'
import { cn } from '../../lib/utils'

export function Switch({ className, ...props }: ComponentPropsWithoutRef<typeof Primitive.Root>) {
  return <Primitive.Root className={cn('inline-flex h-6 w-11 shrink-0 items-center rounded-full bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=checked]:bg-primary disabled:opacity-50', className)} {...props}><Primitive.Thumb className="size-4 translate-x-1 rounded-full bg-white shadow-sm transition-transform data-[state=checked]:translate-x-6 data-[state=checked]:bg-primary-foreground" /></Primitive.Root>
}
