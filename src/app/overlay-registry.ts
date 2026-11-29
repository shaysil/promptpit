// Maps an overlay view to the component that renders it. Later milestones register their viewers
// here (likers M4.x, code M6.x, live M6.x, lightbox M3.x); a lazy() component fits the type.
import { lazy, type ComponentType } from 'react'
import type { OverlayState, OverlayView } from './overlay'

export const overlayRegistry: Partial<
  Record<OverlayView, ComponentType<{ overlay: OverlayState; onClose(): void }>>
> = {
  compose: lazy(() => import('@/features/composer/ComposeOverlay').then((m) => ({ default: m.ComposeOverlay }))),
}
