export type Theme = 'dark' | 'light'
export const THEME_KEY = 'ds-theme'

export function readTheme(): Theme {
  if (typeof window === 'undefined') return 'dark'
  return window.localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark'
}
