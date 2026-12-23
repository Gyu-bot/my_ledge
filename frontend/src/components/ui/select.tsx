import { forwardRef, type ComponentPropsWithoutRef } from 'react'
import * as Primitive from '@radix-ui/react-select'
import { Check, ChevronDown } from 'lucide-react'
import { cn } from '../../lib/utils'

export const Select = Primitive.Root
export const SelectValue = Primitive.Value
export function SelectTrigger({ className, children, ...props }: ComponentPropsWithoutRef<typeof Primitive.Trigger>) {
  return <Primitive.Trigger className={cn('inline-flex min-h-9 min-w-0 items-center justify-between gap-2 rounded-md border border-input bg-card px-2.5 text-label focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', className)} {...props}>{children}<Primitive.Icon><ChevronDown className="size-4" /></Primitive.Icon></Primitive.Trigger>
}
export function SelectContent({ children, ...props }: ComponentPropsWithoutRef<typeof Primitive.Content>) {
  return <Primitive.Portal><Primitive.Content position="popper" sideOffset={4} className="z-[60] max-h-[var(--radix-select-content-available-height)] overflow-auto rounded-md border border-ui-border bg-popover p-1 text-popover-foreground shadow-raised" {...props}><Primitive.Viewport>{children}</Primitive.Viewport></Primitive.Content></Primitive.Portal>
}
export function SelectItem({ children, ...props }: ComponentPropsWithoutRef<typeof Primitive.Item>) {
  return <Primitive.Item className="relative rounded px-2 py-1.5 pl-7 text-sm outline-none data-[highlighted]:bg-secondary data-[disabled]:opacity-50" {...props}><Primitive.ItemIndicator className="absolute left-2 top-2"><Check className="size-3.5" /></Primitive.ItemIndicator><Primitive.ItemText>{children}</Primitive.ItemText></Primitive.Item>
}
export const NativeSelect = forwardRef<HTMLSelectElement, ComponentPropsWithoutRef<'select'>>(({ className, ...props }, ref) => (
  <select ref={ref} className={cn('min-h-9 max-w-full rounded-md border border-input bg-card px-2.5 text-label text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50', className)} {...props} />
))
NativeSelect.displayName = 'NativeSelect'
