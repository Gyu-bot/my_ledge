/** 달 칸 색 — docs/frontend-design-tokens.md "달 칸" */
export type CellTone = 'on' | 'past' | 'missing' | 'rest' | 'empty'
export const CELL_CLASS: Record<CellTone, string> = {
  on: 'bg-accent',
  past: 'bg-cell-past',
  missing: 'cell-missing',
  rest: 'bg-cell-rest',
  empty: 'cell-empty',
}
