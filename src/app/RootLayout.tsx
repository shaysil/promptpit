import { Outlet } from 'react-router'
import { OverlayHost } from './OverlayHost'

/** Root of the route tree: every screen, in or out of the shell, can open a history overlay. */
export function RootLayout() {
  return (
    <>
      <Outlet />
      <OverlayHost />
    </>
  )
}
