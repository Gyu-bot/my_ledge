import * as Primitive from '@radix-ui/react-dropdown-menu'
import type { ComponentPropsWithoutRef } from 'react'
import { cn } from '../../lib/utils'

export const DropdownMenu = Primitive.Root
export const DropdownMenuTrigger = Primitive.Trigger
export function DropdownMenuContent({ className, ...props }: ComponentPropsWithoutRef<typeof Primitive.Content>) {
  return <Primitive.Portal><Primitive.Content sideOffset={4} className={cn('z-[60] min-w-32 rounded-md border border-ui-border bg-popover p-1 text-popover-foreground shadow-lg', className)} {...props} /></Primitive.Portal>
}
export function DropdownMenuItem({ className, ...props }: ComponentPropsWithoutRef<typeof Primitive.Item>) {
  return <Primitive.Item className={cn('cursor-default rounded px-2 py-1.5 text-sm outline-none data-[highlighted]:bg-secondary data-[disabled]:opacity-50', className)} {...props} />
}
