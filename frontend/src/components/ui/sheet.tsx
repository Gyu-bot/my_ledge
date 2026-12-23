import * as Primitive from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { forwardRef, type ComponentPropsWithoutRef } from 'react'
import { cn } from '../../lib/utils'

export const Sheet = Primitive.Root
export const SheetTrigger = Primitive.Trigger
export const SheetClose = Primitive.Close
export const SheetTitle = Primitive.Title
export const SheetDescription = Primitive.Description
export const SheetContent = forwardRef<HTMLDivElement, ComponentPropsWithoutRef<typeof Primitive.Content> & { closeLabel?: string }>(({ className, children, closeLabel = '닫기', ...props }, ref) => (
  <Primitive.Portal>
    <Primitive.Overlay className="fixed inset-0 z-50 bg-black/40" />
    <Primitive.Content ref={ref} className={cn('fixed inset-y-0 right-0 z-50 w-full max-w-xl overflow-y-auto overscroll-contain border-l border-ui-border bg-card p-4 pb-[max(env(safe-area-inset-bottom),1rem)] text-card-foreground shadow-raised outline-none sm:p-6', className)} {...props}>
      {children}
      <Primitive.Close aria-label={closeLabel} className="absolute right-3 top-3 rounded p-1.5 focus-visible:ring-2 focus-visible:ring-ring"><X className="size-5" /></Primitive.Close>
    </Primitive.Content>
  </Primitive.Portal>
))
SheetContent.displayName = 'SheetContent'
