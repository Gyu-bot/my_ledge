import * as Primitive from '@radix-ui/react-separator'
import type { ComponentPropsWithoutRef } from 'react'
import { cn } from '../../lib/utils'

export function Separator({ className, orientation = 'horizontal', decorative = true, ...props }: ComponentPropsWithoutRef<typeof Primitive.Root>) {
  return <Primitive.Root decorative={decorative} orientation={orientation} className={cn('shrink-0 bg-ui-border', orientation === 'horizontal' ? 'h-px w-full' : 'h-full w-px', className)} {...props} />
}
