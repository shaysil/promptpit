import { useSyncExternalStore } from 'react'

export type Breakpoint = 'phone' | 'wide'

// SPEC §6.1: below 640 px is the phone shell; the wide one has the top bar.
const WIDE_QUERY = '(min-width: 640px)'

let cached: { source: typeof window.matchMedia; wide: MediaQueryList } | null = null

/** The MediaQueryList, created once (lazily). Rebuilt only if `window.matchMedia` is replaced, as tests do. */
function wideList(): MediaQueryList | null {
  if (typeof window.matchMedia !== 'function') return null
  if (!cached || cached.source !== window.matchMedia) {
    cached = { source: window.matchMedia, wide: window.matchMedia(WIDE_QUERY) }
  }
  return cached.wide
}

function subscribe(onChange: () => void): () => void {
  const list = wideList()
  list?.addEventListener('change', onChange)
  return () => list?.removeEventListener('change', onChange)
}

const snapshot = (): Breakpoint => (wideList()?.matches ? 'wide' : 'phone')

/** The active layout width class. Only one layout's navigation is ever in the DOM. */
export function useBreakpoint(): Breakpoint {
  return useSyncExternalStore(subscribe, snapshot, () => 'phone')
}
