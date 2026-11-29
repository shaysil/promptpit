import { Outlet, ScrollRestoration, type Location } from 'react-router'
import { OverlayHost } from './OverlayHost'
import { withoutOverlay } from './overlay'

/** Scroll positions are per page: opening or closing an overlay (search params) keeps the key. */
function scrollKey({ pathname, search }: Location): string {
  const rest = withoutOverlay(search).toString()
  return rest ? `${pathname}?${rest}` : pathname
}

/** Root of the route tree: every screen, in or out of the shell, can open a history overlay. */
export function RootLayout() {
  return (
    <>
      <Outlet />
      <OverlayHost />
      <ScrollRestoration getKey={scrollKey} />
    </>
  )
}
