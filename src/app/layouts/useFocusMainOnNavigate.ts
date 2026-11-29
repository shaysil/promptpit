import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router'
import { MAIN_ID } from './SkipLink'

/**
 * SPEC §10.1: after a client-side route change, move focus to <main> so keyboard and screen-reader
 * users start at the new page. Skips the first render, and ignores search-only changes so opening
 * an overlay never steals focus.
 */
export function useFocusMainOnNavigate(): void {
  const { pathname } = useLocation()
  const previous = useRef(pathname)
  useEffect(() => {
    if (previous.current === pathname) return
    previous.current = pathname
    document.getElementById(MAIN_ID)?.focus({ preventScroll: true })
  }, [pathname])
}
