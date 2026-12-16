// The image viewer (IM-spec §1): the overlay `?view=image&post=<id>&i=<n>`, so Back or Escape closes it (§6.1) and focus
// returns to the tapped image. Full screen: a counter ("2 / 4"), zoom and Close on top, the image (the original, never
// mirrored) with swipe, pinch and double-tap zoom, arrow keys that follow the reading direction, and the description as a
// caption under it. Previous is at the inline-start and next at the inline-end, so both flip in Hebrew.
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { ChevronLeftIcon, ChevronRightIcon, PauseIcon, PlayIcon, XIcon, ZoomInIcon, ZoomOutIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useMatch } from 'react-router'
import type { Post, PostImageView } from '@shared/domain/types.ts'
import { textDirection } from '@shared/rules/direction.ts'
import { altFallback } from '@shared/rules/media.ts'
import type { OverlayState } from '@/app/overlay'
import { Button } from '@/components/ui/button'
import { Dialog, DialogOverlay, DialogPortal, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { useData, usePost, useUser } from '@/data'
import { useMessages, type ThreadMessage } from '@/data/chat-hooks'
import { imagesOf } from '@/features/post-card/post-images'
import { useAuthor } from '@/features/post-card/useAuthor'
import { useReducedMotion } from '@/lib/useReducedMotion'
import { useUiDir } from '@/lib/useUiDir'
import { useZoomPan } from './useZoomPan'

const POPUP =
  'fixed inset-0 z-50 flex flex-col overflow-hidden bg-bg text-ink outline-none duration-200 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0'

/** What the viewer does with a key pressed inside it; the gallery sets it, the popup calls it. */
type KeyHandler = (e: KeyboardEvent<HTMLElement>) => void

/** What the popup (which owns the key presses and the focus) shares with the gallery inside it. */
interface Popup {
  setKeys(handler: KeyHandler | null): void
  element: RefObject<HTMLDivElement | null>
}

export function ImageViewer({ overlay, onClose }: { overlay: OverlayState; onClose(): void }) {
  const { t } = useTranslation()
  const [keys, setKeys] = useState<KeyHandler | null>(null)
  const popup = useRef<HTMLDivElement>(null)
  const shared = useMemo<Popup>(() => ({ setKeys, element: popup }), [])
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogPortal>
        <DialogOverlay />
        <DialogPrimitive.Popup
          ref={popup}
          // The viewer takes the focus itself: the arrow keys reach it from the first press, and it is announced by its title.
          initialFocus={popup}
          data-slot="image-viewer"
          className={POPUP}
          onKeyDown={keys ?? undefined}
        >
          <DialogTitle className="sr-only">{t('media.viewer.title')}</DialogTitle>
          {overlay.postId ? (
            <ViewerForPost key={overlay.postId} postId={overlay.postId} start={overlay.index ?? 0} popup={shared} />
          ) : overlay.messageId ? (
            <ViewerForMessage key={overlay.messageId} messageId={overlay.messageId} conversationId={overlay.conversationId} start={overlay.index ?? 0} popup={shared} />
          ) : (
            <Frame>
              <Unavailable />
            </Frame>
          )}
        </DialogPrimitive.Popup>
      </DialogPortal>
    </Dialog>
  )
}

function Unavailable() {
  const { t } = useTranslation()
  return (
    <p role="alert" className="m-0 max-w-xs px-6 text-center text-body text-muted">
      {t('media.viewer.unavailable')}
    </p>
  )
}

/** The top row and the stage; `top` and `children` are the counter and controls, and the picture area. */
function Frame({ top, children, caption }: { top?: ReactNode; children: ReactNode; caption?: ReactNode }) {
  const { t } = useTranslation()
  return (
    <>
      <header className="flex min-h-14 items-center gap-2 px-3">
        <div className="flex min-w-0 flex-1 items-center">{top}</div>
        <DialogPrimitive.Close render={<Button variant="ghost" size="icon" />}>
          <XIcon aria-hidden />
          <span className="sr-only">{t('media.viewer.close')}</span>
        </DialogPrimitive.Close>
      </header>
      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-surface">{children}</div>
      {caption}
    </>
  )
}

function ViewerForPost({ postId, start, popup }: { postId: string; start: number; popup: Popup }) {
  const post = usePost(postId)
  if (post.data) return <ViewerForImages post={post.data} start={start} popup={popup} />
  return (
    <Frame>
      {post.status === 'loading' ? <Skeleton className="size-full rounded-none" /> : <Unavailable />}
    </Frame>
  )
}

/**
 * The images of a chat message (`?view=image&msg=<id>`): the message is in the thread of the route's conversation, or of
 * the one named by `conv` (a chat window of the dock, whose page is not the thread).
 */
function ViewerForMessage({ messageId, conversationId: named, start, popup }: { messageId: string; conversationId?: string; start: number; popup: Popup }) {
  const routed = useMatch('/messages/:conversationId/*')?.params.conversationId
  const messages = useMessages(named ?? routed)
  const message = messages.data?.find((m) => m.id === messageId)
  if (message && message.images.length > 0) return <ViewerForMessageImages message={message} start={start} popup={popup} />
  return (
    <Frame>
      {messages.status === 'loading' ? <Skeleton className="size-full rounded-none" /> : <Unavailable />}
    </Frame>
  )
}

function ViewerForMessageImages({ message, start, popup }: { message: ThreadMessage; start: number; popup: Popup }) {
  const { t } = useTranslation()
  const author = useUser(message.authorId)
  // A message image has no description and no still thumbnail to check: a GIF waits behind its play button when motion is reduced.
  const images = message.images.map((image) => ({ ...image, thumbReady: false }))
  if (message.authorId && author.status === 'loading') {
    return (
      <Frame>
        <Skeleton className="size-full rounded-none" />
      </Frame>
    )
  }
  return <Gallery images={images} start={start} authorName={author.data?.displayName ?? t('feed.unknownAuthor')} popup={popup} />
}

function ViewerForImages({ post, start, popup }: { post: Post; start: number; popup: Popup }) {
  const author = useAuthor(post.authorId)
  const images = imagesOf(post)
  if (!author) {
    return (
      <Frame>
        <Skeleton className="size-full rounded-none" />
      </Frame>
    )
  }
  if (images.length === 0) {
    return (
      <Frame>
        <Unavailable />
      </Frame>
    )
  }
  return <Gallery images={images} start={start} authorName={author.displayName} popup={popup} />
}

function Gallery({ images, start, authorName, popup }: { images: PostImageView[]; start: number; authorName: string; popup: Popup }) {
  const { t } = useTranslation()
  const uiDir = useUiDir()
  const total = images.length
  const [index, setIndex] = useState(() => Math.min(Math.max(start, 0), total - 1))
  const current = Math.min(index, total - 1)
  const image = images[current]!

  const go = useCallback(
    (step: 1 | -1) => {
      setIndex((i) => Math.min(total - 1, Math.max(0, i + step)))
    },
    [total],
  )
  // "Forward" is to the right in English and to the left in Hebrew: an arrow key or a swipe toward the next image.
  const ltr = uiDir === 'ltr'

  // The arrows reach the viewer as bubbling key presses on its popup, so a field or an input method inside it (and any
  // page behind it) keeps its own keys.
  useEffect(() => {
    popup.setKeys(() => (e: KeyboardEvent<HTMLElement>) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
      if (e.nativeEvent.isComposing || e.keyCode === 229) return
      if (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable]')) return
      e.preventDefault()
      go((e.key === 'ArrowRight') === ltr ? 1 : -1)
    })
    return () => popup.setKeys(null)
  }, [go, ltr, popup])

  // A control of the image just left (its Play button) is gone when the next image shows: the focus goes to the viewer, not the page.
  useEffect(() => {
    const el = popup.element.current
    if (el && !el.contains(document.activeElement)) el.focus()
  }, [current, popup])

  const fallback = altFallback(current + 1, total, authorName)
  const alt = image.alt ?? t(fallback.key, { index: fallback.index, total: fallback.total, name: fallback.name })
  const navButton = 'absolute top-1/2 -translate-y-1/2 aria-disabled:opacity-50'

  return (
    <Frame
      top={
        total > 1 ? (
          // Digits and a slash would swap places in a right-to-left line: the counter reads "2 / 4" in both languages.
          <p dir="ltr" aria-live="polite" aria-atomic="true" className="m-0 ps-2 text-label text-muted">
            {t('media.viewer.counter', { index: current + 1, total })}
          </p>
        ) : null
      }
      caption={
        image.alt ? (
          <p dir={textDirection(image.alt, uiDir)} className="m-0 max-h-[30dvh] overflow-y-auto px-4 py-3 text-body text-ink">
            {image.alt}
          </p>
        ) : null
      }
    >
      <ZoomStage
        key={image.mediaId}
        image={image}
        alt={alt}
        onSwipe={(dx) => go((dx < 0) === ltr ? 1 : -1)}
      />
      {total > 1 ? (
        // Both stay at the ends, marked unavailable, so the focus is never dropped from the viewer.
        <>
          <Button
            variant="secondary"
            size="icon"
            aria-disabled={current === 0}
            onClick={() => go(-1)}
            className={`${navButton} start-3`}
          >
            <ChevronLeftIcon aria-hidden className="rtl:-scale-x-100" />
            <span className="sr-only">{t('media.viewer.previous')}</span>
          </Button>
          <Button
            variant="secondary"
            size="icon"
            aria-disabled={current === total - 1}
            onClick={() => go(1)}
            className={`${navButton} end-3`}
          >
            <ChevronRightIcon aria-hidden className="rtl:-scale-x-100" />
            <span className="sr-only">{t('media.viewer.next')}</span>
          </Button>
        </>
      ) : null}
    </Frame>
  )
}

/**
 * The picture with its gestures and the zoom button. One per image (keyed), so a new image starts unzoomed and paused.
 * An animated GIF moves, unless the person asked for less motion: then it is a still (its thumbnail, or a placeholder
 * when there is none yet, because `?v=thumb` would redirect to the animation) with a Play / Pause button.
 */
function ZoomStage({ image, alt, onSwipe }: { image: PostImageView; alt: string; onSwipe: (dx: number) => void }) {
  const { t } = useTranslation()
  const { media } = useData()
  const uiDir = useUiDir()
  const reduced = useReducedMotion()
  const zoom = useZoomPan(onSwipe)
  const [playing, setPlaying] = useState(false)
  const zoomed = zoom.scale > 1
  const toggle = image.mime === 'image/gif' && reduced
  const still = toggle && !playing
  const placeholder = still && !image.thumbReady
  return (
    <>
      {/* The picture sits clear of the controls: a 64 px band at the bottom (the zoom and play buttons are in it) and, from 640 px,
          one at each side (the arrows). Zoomed in, it may grow over them. */}
      <div {...zoom.handlers} data-slot="image-stage" className="absolute inset-0 flex touch-none items-center justify-center pb-16 select-none sm:px-16">
        {placeholder ? (
          <div
            role="img"
            aria-label={alt}
            dir={image.alt ? textDirection(image.alt, uiDir) : undefined}
            style={{ transform: `translate(${zoom.offset.x}px, ${zoom.offset.y}px) scale(${zoom.scale})` }}
            className="flex size-full items-center justify-center bg-surface p-6 text-center text-body text-muted"
          >
            {image.alt ? <span aria-hidden>{image.alt}</span> : null}
          </div>
        ) : (
          <img
            src={media.urlFor(image.mediaId, still ? 'thumb' : undefined)}
            width={image.width}
            height={image.height}
            alt={alt}
            decoding="async"
            draggable={false}
            style={{ transform: `translate(${zoom.offset.x}px, ${zoom.offset.y}px) scale(${zoom.scale})` }}
            className="size-full object-contain"
          />
        )}
      </div>
      {toggle ? (
        <Button variant="secondary" size="icon" onClick={() => setPlaying(still)} className="absolute start-3 bottom-3">
          {still ? <PlayIcon aria-hidden /> : <PauseIcon aria-hidden />}
          <span className="sr-only">{still ? t('media.gif.play') : t('media.gif.pause')}</span>
        </Button>
      ) : null}
      <Button variant="secondary" size="icon" onClick={zoom.toggle} className="absolute end-3 bottom-3">
        {zoomed ? <ZoomOutIcon aria-hidden /> : <ZoomInIcon aria-hidden />}
        <span className="sr-only">{zoomed ? t('media.viewer.zoomOut') : t('media.viewer.zoomIn')}</span>
      </Button>
    </>
  )
}
