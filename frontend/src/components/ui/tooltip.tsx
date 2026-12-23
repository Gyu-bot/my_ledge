import * as Primitive from '@radix-ui/react-tooltip'
import type { ComponentPropsWithoutRef } from 'react'
import { cn } from '../../lib/utils'

export const TooltipProvider = Primitive.Provider
export const Tooltip = Primitive.Root
export const TooltipTrigger = Primitive.Trigger
export function TooltipContent({ className, ...props }: ComponentPropsWithoutRef<typeof Primitive.Content>) {
  return <Primitive.Portal><Primitive.Content sideOffset={4} className={cn('z-[60] rounded-md bg-foreground px-2.5 py-1.5 text-caption text-background', className)} {...props} /></Primitive.Portal>
}
