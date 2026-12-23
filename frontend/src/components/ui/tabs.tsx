import * as Primitive from '@radix-ui/react-tabs'
import type { ComponentPropsWithoutRef } from 'react'
import { cn } from '../../lib/utils'

export const Tabs = Primitive.Root
export const TabsContent = Primitive.Content
export function TabsList({ className, ...props }: ComponentPropsWithoutRef<typeof Primitive.List>) {
  return <Primitive.List className={cn('no-scrollbar flex max-w-full gap-1 overflow-x-auto border-b border-ui-border', className)} {...props} />
}
export function TabsTrigger({ className, ...props }: ComponentPropsWithoutRef<typeof Primitive.Trigger>) {
  return <Primitive.Trigger className={cn('-mb-px shrink-0 whitespace-nowrap border-b-2 border-transparent px-3 pb-2.5 pt-2 text-body text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring data-[state=active]:border-foreground data-[state=active]:font-semibold data-[state=active]:text-foreground', className)} {...props} />
}
