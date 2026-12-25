# frontend/src Knowledge

Scope: Vite React application source under `frontend/src`.

## Where To Look

| Task | Path |
|---|---|
| App provider shell | `App.tsx` |
| Routes and redirects | `router.tsx`, `shell/legacyRoutes.ts` |
| Layout/navigation | `shell/` |
| Feature pages | `features/` |
| API clients | `api/` |
| React Query hooks | `hooks/` |
| shadcn/ui wrappers and charts | `components/ui/` |
| Ledger DS primitives and tokens | `ds/`, `index.css` |
| Shared utilities | `lib/` |
| Shared types | `types/` |

## Rules

- Keep TypeScript strict. Do not use `any`, `@ts-ignore`, or class components.
- Put server-state access behind API clients and React Query hooks.
- Keep route definitions in `router.tsx` and the old-address table in `shell/legacyRoutes.ts`. Redirects keep the query and hash.
- Use `shell/navigation.ts` for menu labels, active state, and the sub-views of 정리·자료·설정.
- Build screens from `ds/layout.tsx` (`PageBody`, `Figures`, `Section`, `Panel`) and show months with `CellStrip` and the five tones in `ds/cells.ts`.
- Use shared `components/ui/*` shadcn/ui wrappers backed by Ledger DS tokens before adding page-local primitives. Retain existing DS components where they own the interaction.
- Use `@tanstack/react-table` for new workbench tables and `sonner` for notifications. Use the shell transaction sheet host for transaction editing.
- Do not add a new CSS framework.
- For new charts, use shadcn Charts (Recharts) from `components/ui/chart.tsx` and provide a text/table equivalent for essential data.

## UI Contract

- Operational screens should be dense, scannable, and work-focused.
- Preserve visible signs/labels for financial meaning; do not rely on color alone.
- Use estimate tokens only for estimates.
- Keep dangerous actions behind preview/confirmation flows.
- Frontend changes need Vitest/lint/typecheck and a browser or equivalent visual check when feasible.

## Runtime

- API calls normally go through the Vite proxy or deployed `/api` proxy.
- The browser holds no API key. `features/auth/AuthGate.tsx` gates the app on the login cookie, and `apiFetch` turns a 401 into the login screen. Never put a secret in `VITE_*`, `runtime-config.js`, or a Docker build argument.
- Local browser targets must use explicit `http://...` URLs.
