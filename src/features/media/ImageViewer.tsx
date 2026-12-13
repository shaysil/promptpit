// The image viewer (IM-spec §1): the overlay `?view=image&post=<id>&i=<n>`, so Back or Escape closes it (§6.1) and focus
// returns to the tapped image. Full screen: a counter ("2 / 4"), zoom and Close on top, the image (the original, never
// mirrored) with swipe, pinch and double-tap zoom, arrow keys that follow the reading direction, and the description as a
// caption under it. Previous is at the inline-start and next at the inline-end, so both flip in Hebrew.
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { ChevronLeftIcon, ChevronRightIcon, XIcon, ZoomInIcon, ZoomOutIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { Post, PostImageView } from '@shared/domain/types.ts'
import { textDirection } from '@shared/rules/direction.ts'
import { altFallback } from '@shared/rules/media.ts'
import type { OverlayState } from '@/app/overlay'
import { Button } from '@/components/ui/button'
import { Dialog, DialogOverlay, DialogPortal, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { useData, usePost } from '@/data'
import { imagesOf } from '@/features/post-card/post-images'
import { useAuthor } from '@/features/post-card/useAuthor'
import { useUiDir } from '@/lib/useUiDir'
import { useZoomPan } from './useZoomPan'

const POPUP =
  'fixed inset-0 z-50 flex flex-col overflow-hidden bg-bg text-ink outline-none duration-200 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0'

export function ImageViewer({ overlay, onClose }: { overlay: OverlayState; onClose(): void }) {
  const { t } = useTranslation()
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogPortal>
        <DialogOverlay />
        <DialogPrimitive.Popup data-slot="image-viewer" className={POPUP}>
          <DialogTitle className="sr-only">{t('media.viewer.title')}</DialogTitle>
          {overlay.postId ? (
            <ViewerForPost key={overlay.postId} postId={overlay.postId} start={overlay.index ?? 0} />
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

function ViewerForPost({ postId, start }: { postId: string; start: number }) {
  const post = usePost(postId)
  if (post.data) return <ViewerForImages post={post.data} start={start} />
  return (
    <Frame>
      {post.status === 'loading' ? <Skeleton className="size-full rounded-none" /> : <Unavailable />}
    </Frame>
  )
}

function ViewerForImages({ post, start }: { post: Post; start: number }) {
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
  return <Gallery images={images} start={start} authorName={author.displayName} />
}

function Gallery({ images, start, authorName }: { images: PostImageView[]; start: number; authorName: string }) {
  const { t } = useTranslation()
  const { media } = useData()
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

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
      e.preventDefault()
      go((e.key === 'ArrowRight') === ltr ? 1 : -1)
    }
    // Capturing: a control inside the viewer may stop the event on its way up, and the arrows still change the image.
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [go, ltr])

  const fallback = altFallback(current + 1, total, authorName)
  const alt = image.alt ?? t(fallback.key, { index: fallback.index, total: fallback.total, name: fallback.name })
  const navButton = 'absolute top-1/2 -translate-y-1/2'

  return (
    <Frame
      top={
        total > 1 ? (
          // Digits and a slash would swap places in a right-to-left line: the counter reads "2 / 4" in both languages.
          <p dir="ltr" className="m-0 ps-2 text-label text-muted">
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
        src={media.urlFor(image.mediaId)}
        onSwipe={(dx) => go((dx < 0) === ltr ? 1 : -1)}
      />
      {total > 1 && current > 0 ? (
        <Button variant="secondary" size="icon" onClick={() => go(-1)} className={`${navButton} start-3`}>
          <ChevronLeftIcon aria-hidden className="rtl:-scale-x-100" />
          <span className="sr-only">{t('media.viewer.previous')}</span>
        </Button>
      ) : null}
      {total > 1 && current < total - 1 ? (
        <Button variant="secondary" size="icon" onClick={() => go(1)} className={`${navButton} end-3`}>
          <ChevronRightIcon aria-hidden className="rtl:-scale-x-100" />
          <span className="sr-only">{t('media.viewer.next')}</span>
        </Button>
      ) : null}
    </Frame>
  )
}

/** The picture with its gestures and the zoom button. One per image (keyed), so a new image starts unzoomed. */
function ZoomStage({ image, alt, src, onSwipe }: { image: PostImageView; alt: string; src: string; onSwipe: (dx: number) => void }) {
  const { t } = useTranslation()
  const zoom = useZoomPan(onSwipe)
  const zoomed = zoom.scale > 1
  return (
    <>
      <div {...zoom.handlers} data-slot="image-stage" className="absolute inset-0 flex touch-none items-center justify-center select-none">
        <img
          src={src}
          width={image.width}
          height={image.height}
          alt={alt}
          decoding="async"
          draggable={false}
          style={{ transform: `translate(${zoom.offset.x}px, ${zoom.offset.y}px) scale(${zoom.scale})` }}
          className="size-full object-contain"
        />
      </div>
      <Button variant="secondary" size="icon" onClick={zoom.toggle} className="absolute end-3 bottom-3">
        {zoomed ? <ZoomOutIcon aria-hidden /> : <ZoomInIcon aria-hidden />}
        <span className="sr-only">{zoomed ? t('media.viewer.zoomOut') : t('media.viewer.zoomIn')}</span>
      </Button>
    </>
  )
}
