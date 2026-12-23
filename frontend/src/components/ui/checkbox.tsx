import * as Primitive from '@radix-ui/react-checkbox'
import { Check, Minus } from 'lucide-react'
import type { ComponentPropsWithoutRef } from 'react'
import { cn } from '../../lib/utils'

export function Checkbox({ className, ...props }: ComponentPropsWithoutRef<typeof Primitive.Root>) {
  return <Primitive.Root className={cn('inline-flex size-4 items-center justify-center rounded border border-input focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=checked]:border-accent data-[state=checked]:bg-accent data-[state=checked]:text-background disabled:opacity-50', className)} {...props}><Primitive.Indicator>{props.checked === 'indeterminate' ? <Minus className="size-3" /> : <Check className="size-3" />}</Primitive.Indicator></Primitive.Root>
}
