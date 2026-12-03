import { Outlet, ScrollRestoration } from 'react-router'
import { OverlayHost } from './OverlayHost'
import { useFocusMainOnNavigate } from './layouts/useFocusMainOnNavigate'

/**
 * Root of the route tree: every screen, in or out of the shell, can open a history overlay.
 * Scroll restoration uses the default per-entry key; opening or closing an overlay passes
 * `preventScrollReset`, and Back restores the position saved when the overlay was opened.
 */
export function RootLayout() {
  // Here, not in the layouts: this effect runs after the children's, so <main> exists by then.
  useFocusMainOnNavigate()
  return (
    <>
      <Outlet />
      <OverlayHost />
      <ScrollRestoration />
    </>
  )
}
