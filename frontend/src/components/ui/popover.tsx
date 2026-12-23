import * as Primitive from '@radix-ui/react-popover'
import type { ComponentPropsWithoutRef } from 'react'
import { cn } from '../../lib/utils'

export const Popover = Primitive.Root
export const PopoverTrigger = Primitive.Trigger
export const PopoverClose = Primitive.Close
export function PopoverContent({ className, ...props }: ComponentPropsWithoutRef<typeof Primitive.Content>) {
  return <Primitive.Portal><Primitive.Content sideOffset={5} className={cn('z-[60] max-w-[calc(100vw-2rem)] rounded-lg border border-ui-border bg-popover p-3 text-popover-foreground shadow-raised', className)} {...props} /></Primitive.Portal>
}
