// Maps an overlay view to the component that renders it. Later milestones register their viewers
// here (code M6.x, live M6.x); a lazy() component fits the type.
import { lazy, type ComponentType } from 'react'
import type { OverlayState, OverlayView } from './overlay'

export const overlayRegistry: Partial<
  Record<OverlayView, ComponentType<{ overlay: OverlayState; onClose(): void }>>
> = {
  compose: lazy(() => import('@/features/composer/ComposerDialog').then((m) => ({ default: m.ComposerDialog }))),
  edit: lazy(() => import('@/features/post-card/EditPostDialog').then((m) => ({ default: m.EditPostDialog }))),
  likers: lazy(() => import('@/features/engagement/LikersDialog').then((m) => ({ default: m.LikersDialog }))),
  // The viewer, and the highlighter it loads, are fetched only when it opens (SPEC §6.5.4).
  code: lazy(() => import('@/features/github/CodeViewer').then((m) => ({ default: m.CodeViewer }))),
}
