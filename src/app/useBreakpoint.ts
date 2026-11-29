import { useSyncExternalStore } from 'react'

export type Breakpoint = 'phone' | 'tablet' | 'desktop'

// SPEC §6.1: < 640 phone, 640-1023 tablet, >= 1024 desktop.
const TABLET_QUERY = '(min-width: 640px)'
const DESKTOP_QUERY = '(min-width: 1024px)'

function matches(query: string): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(query).matches
}

function subscribe(onChange: () => void): () => void {
  if (typeof window.matchMedia !== 'function') return () => {}
  const lists = [window.matchMedia(TABLET_QUERY), window.matchMedia(DESKTOP_QUERY)]
  for (const l of lists) l.addEventListener('change', onChange)
  return () => {
    for (const l of lists) l.removeEventListener('change', onChange)
  }
}

function snapshot(): Breakpoint {
  if (matches(DESKTOP_QUERY)) return 'desktop'
  if (matches(TABLET_QUERY)) return 'tablet'
  return 'phone'
}

/** The active layout width class. Only one layout's navigation is ever in the DOM. */
export function useBreakpoint(): Breakpoint {
  return useSyncExternalStore(subscribe, snapshot, () => 'phone')
}
