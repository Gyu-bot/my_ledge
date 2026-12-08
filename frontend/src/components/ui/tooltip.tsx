import * as Primitive from '@radix-ui/react-tooltip'
import type { ComponentPropsWithoutRef } from 'react'
import { cn } from '../../lib/utils'

export const TooltipProvider = Primitive.Provider
export const Tooltip = Primitive.Root
export const TooltipTrigger = Primitive.Trigger
export function TooltipContent({ className, ...props }: ComponentPropsWithoutRef<typeof Primitive.Content>) {
  return <Primitive.Portal><Primitive.Content sideOffset={4} className={cn('z-[60] rounded-md border border-ui-border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-md', className)} {...props} /></Primitive.Portal>
}
