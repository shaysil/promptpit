import { ImageIcon, LoaderCircleIcon, XIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { useData } from '@/data'
import type { ComposerImage } from '@/features/composer/validate'
import { cn } from '@/lib/utils'

/**
 * The pictures of the message being written: small tiles, each with its progress while it is prepared and sent, what is wrong
 * with it (and Retry when trying again can help), and Remove. A chat picture has no description and no order to set.
 */
export function ComposerImages({
  images,
  onRemove,
  onRetry,
}: {
  images: readonly ComposerImage[]
  onRemove(key: string): void
  onRetry(key: string): void
}) {
  const { t } = useTranslation()
  const data = useData()
  if (images.length === 0) return null
  return (
    <ul data-slot="chat-images" className="m-0 flex list-none flex-wrap gap-2 p-0">
      {images.map((image, index) => {
        const busy = image.status === 'processing' || image.status === 'uploading'
        const src = image.preview ?? (image.mediaId ? data.media.urlFor(image.mediaId, 'thumb') : undefined)
        return (
          <li
            key={image.key}
            data-key={image.key}
            aria-label={t('composer.images.item', { index: index + 1, total: images.length })}
            className={cn('flex w-20 flex-col gap-1', image.status === 'failed' && 'w-40')}
          >
            {/* The tile clips its picture; Remove sits outside the clip, so its 44 px hit area is not cut off at the tile's edge. */}
            <div className="relative size-20">
              <div className={cn('relative size-full overflow-hidden rounded-panel bg-surface', image.status === 'failed' && 'border border-danger')}>
                {src ? (
                  <img src={src} alt="" width={80} height={80} decoding="async" className="size-full object-cover" />
                ) : (
                  <span className="flex size-full items-center justify-center text-muted">
                    <ImageIcon aria-hidden className="size-6" />
                  </span>
                )}
                {busy ? (
                  <span
                    role="progressbar"
                    aria-label={t(image.status === 'uploading' ? 'composer.images.uploadProgress' : 'composer.images.processing')}
                    aria-valuemin={image.status === 'uploading' ? 0 : undefined}
                    aria-valuemax={image.status === 'uploading' ? 100 : undefined}
                    aria-valuenow={image.status === 'uploading' ? Math.round(image.progress * 100) : undefined}
                    className="absolute inset-0 flex items-center justify-center bg-bg/70"
                  >
                    <LoaderCircleIcon aria-hidden className="size-6 animate-spin text-muted motion-reduce:animate-none" />
                  </span>
                ) : null}
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                data-control="remove"
                aria-label={t('composer.images.remove', { index: index + 1 })}
                className="absolute end-0.5 top-0.5 bg-bg/80 hover:bg-bg"
                onClick={() => onRemove(image.key)}
              >
                <XIcon aria-hidden className="size-4" />
              </Button>
            </div>
            {image.status === 'failed' && image.failure ? (
              <>
                <p role="alert" className="m-0 text-meta text-danger">
                  {t(image.failure.key)}
                </p>
                {image.failure.retry ? (
                  <Button type="button" variant="secondary" onClick={() => onRetry(image.key)}>
                    {t('composer.images.retry')}
                  </Button>
                ) : null}
              </>
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}
