import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router'
import { MAIN_ID } from './SkipLink'

/**
 * SPEC §10.1: after a client-side route change, move focus to <main> so keyboard and screen-reader
 * users start at the new page. Skips the first render, and ignores search-only changes so opening
 * an overlay never steals focus. A form field the new page has already focused (the post page's
 * comment field, when it was cached) keeps the focus.
 */
export function useFocusMainOnNavigate(): void {
  const { pathname } = useLocation()
  const previous = useRef(pathname)
  useEffect(() => {
    if (previous.current === pathname) return
    previous.current = pathname
    const main = document.getElementById(MAIN_ID)
    const active = document.activeElement
    if (main?.contains(active) && active?.matches('input, textarea, select')) return
    main?.focus({ preventScroll: true })
  }, [pathname])
}
