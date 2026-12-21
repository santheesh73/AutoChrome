import { getSettings, onSettingsChanged } from './settings'

export type Theme = 'system' | 'dark' | 'light'
export const THEMES: { id: Theme; label: string }[] = [
  { id: 'system', label: 'System' },
  { id: 'dark', label: 'Dark' },
  { id: 'light', label: 'Light' },
]
const CACHE_KEY = 'spidy-theme'

export function resolveTheme(theme: Theme | undefined, systemPrefersDark: boolean): 'dark' | 'light' {
  if (theme === 'dark' || theme === 'light') return theme
  return systemPrefersDark ? 'dark' : 'light'
}

const media = () => window.matchMedia('(prefers-color-scheme: dark)')

export function applyTheme(theme: Theme | undefined): void {
  document.documentElement.dataset.theme = resolveTheme(theme, media().matches)
  try { localStorage.setItem(CACHE_KEY, theme ?? 'system') } catch { /* storage may be unavailable */ }
}

/** Applies the saved theme before first paint (from a cache), then keeps it in step with Settings and the system. */
export function initTheme(): void {
  let current: Theme = 'system'
  try { current = (localStorage.getItem(CACHE_KEY) as Theme | null) ?? 'system' } catch { /* ignore */ }
  applyTheme(current)
  void getSettings().then((s) => { current = s.theme; applyTheme(current) })
  onSettingsChanged((s) => { current = s.theme; applyTheme(current) })
  media().addEventListener('change', () => current === 'system' && applyTheme(current))
}
