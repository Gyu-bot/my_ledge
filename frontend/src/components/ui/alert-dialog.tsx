import * as Primitive from '@radix-ui/react-alert-dialog'
import type { ComponentPropsWithoutRef } from 'react'
import { cn } from '../../lib/utils'

export const AlertDialog = Primitive.Root
export const AlertDialogTrigger = Primitive.Trigger
export const AlertDialogAction = Primitive.Action
export const AlertDialogCancel = Primitive.Cancel
export const AlertDialogTitle = Primitive.Title
export const AlertDialogDescription = Primitive.Description
export function AlertDialogContent({ className, ...props }: ComponentPropsWithoutRef<typeof Primitive.Content>) {
  return <Primitive.Portal><Primitive.Overlay className="fixed inset-0 z-[60] bg-black/60" /><Primitive.Content className={cn('fixed left-1/2 top-1/2 z-[60] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 space-y-3 rounded-lg border border-ui-border bg-card p-5 shadow-xl', className)} {...props} /></Primitive.Portal>
}
