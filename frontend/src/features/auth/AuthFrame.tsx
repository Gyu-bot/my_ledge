import type { ReactNode } from 'react'

export function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-background px-4 py-10">
      <div className="w-full max-w-xs space-y-5">
        <div className="flex items-center gap-2.5">
          <span className="grid size-[26px] shrink-0 place-items-center rounded-md bg-foreground text-label font-bold text-background" aria-hidden="true">L</span>
          <h1 className="text-section">My Ledge</h1>
        </div>
        {children}
      </div>
    </main>
  )
}
