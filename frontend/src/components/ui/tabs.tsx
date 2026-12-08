import * as Primitive from '@radix-ui/react-tabs'
import type { ComponentPropsWithoutRef } from 'react'
import { cn } from '../../lib/utils'

export const Tabs = Primitive.Root
export const TabsContent = Primitive.Content
export function TabsList({ className, ...props }: ComponentPropsWithoutRef<typeof Primitive.List>) {
  return <Primitive.List className={cn('grid grid-cols-3 gap-1 rounded-lg bg-muted p-1', className)} {...props} />
}
export function TabsTrigger({ className, ...props }: ComponentPropsWithoutRef<typeof Primitive.Trigger>) {
  return <Primitive.Trigger className={cn('min-w-0 rounded-md px-1 py-2 text-xs font-medium leading-tight text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=active]:bg-card data-[state=active]:text-foreground sm:px-3 sm:text-sm', className)} {...props} />
}
