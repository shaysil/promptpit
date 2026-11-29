import { Suspense } from 'react'
import { useOverlay } from './overlay'
import { overlayRegistry } from './overlay-registry'

/** Renders the overlay named by the URL (if one is registered). Mounted once, in the root layout. */
export function OverlayHost() {
  const { overlay, close } = useOverlay()
  if (!overlay) return null
  const View = overlayRegistry[overlay.view]
  if (!View) return null
  return (
    <Suspense fallback={null}>
      <View overlay={overlay} onClose={close} />
    </Suspense>
  )
}
