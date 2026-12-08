import { Info } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from './tooltip'

/** A short explanation, not a container for actions or critical status. */
export function InfoTooltip({ label, content }: { label: string; content: ReactNode }) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const view = trigger.current?.ownerDocument.defaultView
    // The status popover and tooltip use different Radix dismissable layers.
    // Close this tooltip before a parent layer receives the same Escape.
    const dismiss = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
    }
    view?.addEventListener('keydown', dismiss, true)
    return () => view?.removeEventListener('keydown', dismiss, true)
  }, [open])

  if (!content) return null

  return (
    <TooltipProvider delayDuration={150}>
      <Tooltip open={open} onOpenChange={setOpen}>
        <TooltipTrigger
          ref={trigger}
          type="button"
          aria-label={`${label} 설명`}
          aria-expanded={open}
          className="inline-flex min-h-6 min-w-6 shrink-0 items-center justify-center rounded-full p-0.5 align-middle text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          // Radix normally dismisses on pointer-down/click. Keep click as a toggle,
          // including on touch where the hover handler does not open the tooltip.
          onPointerDown={(event) => event.preventDefault()}
          onClick={(event) => {
            event.preventDefault()
            event.stopPropagation()
            setOpen((current) => !current)
          }}
        >
          <Info className="size-3.5" aria-hidden="true" />
        </TooltipTrigger>
        <TooltipContent
          className="max-w-[min(20rem,calc(100vw-1.5rem))] break-keep break-words text-xs leading-relaxed sm:max-w-sm"
          collisionPadding={12}
          onPointerDownOutside={(event) => {
            // The portaled layer also sees a tap on its own trigger as external.
            // Leave that tap to the trigger so dismissal and toggle do not race.
            const target = event.detail.originalEvent.target
            if (target instanceof Node && trigger.current?.contains(target)) event.preventDefault()
          }}
        >
          {content}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}
