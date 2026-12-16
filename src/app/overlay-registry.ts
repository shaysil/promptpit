// Maps an overlay view to the component that renders it. Later milestones register their viewers
// here (code M6.6, live M6.7); a lazy() component fits the type.
import { lazy, type ComponentType } from 'react'
import type { OverlayState, OverlayView } from './overlay'

export const overlayRegistry: Partial<
  Record<OverlayView, ComponentType<{ overlay: OverlayState; onClose(): void }>>
> = {
  compose: lazy(() => import('@/features/composer/load').then((m) => m.loadComposerDialog())),
  edit: lazy(() => import('@/features/composer/load').then((m) => m.loadEditPostDialog())),
  likers: lazy(() => import('@/features/engagement/LikersDialog').then((m) => ({ default: m.LikersDialog }))),
  // The viewer, and the highlighter it loads, are fetched only when it opens (SPEC §6.5.4).
  code: lazy(() => import('@/features/github/CodeViewer').then((m) => ({ default: m.CodeViewer }))),
  live: lazy(() => import('@/features/github/LiveViewer').then((m) => ({ default: m.LiveViewer }))),
  image: lazy(() => import('@/features/media/ImageViewer').then((m) => ({ default: m.ImageViewer }))),
  // "Send in a message" (RC-spec §4): fetched when the post menu's item is chosen.
  share: lazy(() => import('@/features/messages/SharePicker').then((m) => ({ default: m.SharePicker }))),
  // "List in the market" / "Edit listing" (MK-spec §2): fetched when the post menu's item is chosen, with the market strings.
  listing: lazy(() => import('@/features/market/load').then((m) => m.loadListingDialog())),
  // The avatar crop (IM-spec §2): fetched when a photo is picked in Settings.
  avatar: lazy(() => import('@/features/settings/sections/AvatarCrop').then((m) => ({ default: m.AvatarCrop }))),
}
