import { createContext, useCallback, useEffect, useContext, useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { readUiPrefs, writeUiPrefs, type ThemePref } from '@/data/ui-prefs'

export type ResolvedTheme = 'light' | 'dark'

interface ThemeContextValue {
  pref: ThemePref
  resolved: ResolvedTheme
  setPref(pref: ThemePref): void
}

const DARK_QUERY = '(prefers-color-scheme: dark)'

export function resolveTheme(pref: ThemePref, prefersDark: boolean): ResolvedTheme {
  if (pref === 'system') return prefersDark ? 'dark' : 'light'
  return pref
}

function systemPrefersDark(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(DARK_QUERY).matches
}

function subscribeToSystem(onChange: () => void): () => void {
  if (typeof window.matchMedia !== 'function') return () => {}
  const mql = window.matchMedia(DARK_QUERY)
  mql.addEventListener('change', onChange)
  return () => mql.removeEventListener('change', onChange)
}

const ThemeContext = createContext<ThemeContextValue | null>(null)

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [pref, setPrefState] = useState<ThemePref>(() => readUiPrefs().theme)
  const prefersDark = useSyncExternalStore(subscribeToSystem, systemPrefersDark, () => false)

  // Another tab changed the theme (localStorage 'pp.ui'): follow it. A null key means storage was cleared.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'pp.ui' || e.key === null) setPrefState(readUiPrefs().theme)
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  const resolved = resolveTheme(pref, prefersDark)

  useLayoutEffect(() => {
    document.documentElement.classList.toggle('dark', resolved === 'dark')
  }, [resolved])

  const setPref = useCallback((next: ThemePref) => {
    writeUiPrefs({ theme: next })
    setPrefState(next)
  }, [])

  const value = useMemo(() => ({ pref, resolved, setPref }), [pref, resolved, setPref])
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext)
  if (!ctx) throw new Error('useTheme must be used inside <ThemeProvider>')
  return ctx
}
