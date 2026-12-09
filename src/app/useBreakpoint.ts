import { useSyncExternalStore } from 'react'

export type Breakpoint = 'phone' | 'wide'

// SPEC §6.1: below 640 px is the phone shell; the wide one has the top bar.
const WIDE_QUERY = '(min-width: 640px)'
// NETWORK §2: from 1120 px the home page has three columns.
const COLUMNS_QUERY = '(min-width: 1120px)'

let source: typeof window.matchMedia | null = null
const lists = new Map<string, MediaQueryList>()

/** The MediaQueryList for a query, created once (lazily). Rebuilt only if `window.matchMedia` is replaced, as tests do. */
function listFor(query: string): MediaQueryList | null {
  if (typeof window.matchMedia !== 'function') return null
  if (source !== window.matchMedia) {
    source = window.matchMedia
    lists.clear()
  }
  let list = lists.get(query)
  if (!list) {
    list = window.matchMedia(query)
    lists.set(query, list)
  }
  return list
}

function store(query: string) {
  return {
    subscribe(onChange: () => void): () => void {
      const list = listFor(query)
      list?.addEventListener('change', onChange)
      return () => list?.removeEventListener('change', onChange)
    },
    snapshot: () => listFor(query)?.matches ?? false,
  }
}

const wide = store(WIDE_QUERY)
const columns = store(COLUMNS_QUERY)

/** The active layout width class. Only one layout's navigation is ever in the DOM. */
export function useBreakpoint(): Breakpoint {
  return useSyncExternalStore(wide.subscribe, wide.snapshot, () => false) ? 'wide' : 'phone'
}

/** True from 1120 px: the home page's three columns (profile summary, feed, side column). */
export function useThreeColumns(): boolean {
  return useSyncExternalStore(columns.subscribe, columns.snapshot, () => false)
}
