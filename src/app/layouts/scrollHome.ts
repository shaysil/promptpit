import type { MouseEvent } from 'react'

/** SPEC §6.1: a link home, tapped on the home screen, scrolls to the top and leaves the URL (tab, filter) alone. */
export function scrollTopIfHome(event: MouseEvent, pathname: string): void {
  if (pathname !== '/') return
  // A modified click opens a new tab or window, as on any link.
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  event.preventDefault()
  window.scrollTo({ top: 0 })
}
