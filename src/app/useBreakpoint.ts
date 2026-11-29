import { useSyncExternalStore } from 'react'

export type Breakpoint = 'phone' | 'tablet' | 'desktop'

// SPEC §6.1: < 640 phone, 640-1023 tablet, >= 1024 desktop.
const TABLET_QUERY = '(min-width: 640px)'
const DESKTOP_QUERY = '(min-width: 1024px)'

interface Lists {
  source: typeof window.matchMedia
  tablet: MediaQueryList
  desktop: MediaQueryList
}

let cached: Lists | null = null

/** The two MediaQueryLists, created once (lazily). Rebuilt only if `window.matchMedia` is replaced, as tests do. */
function lists(): Lists | null {
  if (typeof window.matchMedia !== 'function') return null
  if (!cached || cached.source !== window.matchMedia) {
    cached = {
      source: window.matchMedia,
      tablet: window.matchMedia(TABLET_QUERY),
      desktop: window.matchMedia(DESKTOP_QUERY),
    }
  }
  return cached
}

function subscribe(onChange: () => void): () => void {
  const l = lists()
  if (!l) return () => {}
  l.tablet.addEventListener('change', onChange)
  l.desktop.addEventListener('change', onChange)
  return () => {
    l.tablet.removeEventListener('change', onChange)
    l.desktop.removeEventListener('change', onChange)
  }
}

function snapshot(): Breakpoint {
  const l = lists()
  if (l?.desktop.matches) return 'desktop'
  if (l?.tablet.matches) return 'tablet'
  return 'phone'
}

/** The active layout width class. Only one layout's navigation is ever in the DOM. */
export function useBreakpoint(): Breakpoint {
  return useSyncExternalStore(subscribe, snapshot, () => 'phone')
}
