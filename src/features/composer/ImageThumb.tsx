// One image of the composer (IM-spec §1): a thumbnail with its progress ring, what is wrong with it, and its controls: Move
// earlier and later (buttons, so the keyboard and screen readers can order images), Add description (alt text) and Remove.
import { useEffect, useRef, useState } from 'react'
import { ChevronDownIcon, ChevronUpIcon, ImageIcon, LoaderCircleIcon, XIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { MEDIA_LIMITS } from '@shared/rules/media.ts'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useData } from '@/data'
import type { ComposerImage } from './validate'

const RING = { radius: 20, stroke: 4 }
const CIRCUMFERENCE = 2 * Math.PI * RING.radius

/** The ring over the thumbnail while the image is prepared (turning) or sent (filling). */
function ProgressRing({ image }: { image: ComposerImage }) {
  const { t } = useTranslation()
  const sending = image.status === 'uploading'
  const percent = Math.round(Math.min(Math.max(image.progress, 0), 1) * 100)
  return (
    <span
      role="progressbar"
      aria-label={t(sending ? 'composer.images.uploadProgress' : 'composer.images.processing')}
      aria-valuemin={sending ? 0 : undefined}
      aria-valuemax={sending ? 100 : undefined}
      aria-valuenow={sending ? percent : undefined}
      className="absolute inset-0 flex items-center justify-center bg-bg/70"
    >
      {sending ? (
        <svg aria-hidden viewBox="0 0 48 48" className="size-10 -rotate-90">
          <circle cx="24" cy="24" r={RING.radius} fill="none" strokeWidth={RING.stroke} className="stroke-line-strong" />
          <circle
            cx="24"
            cy="24"
            r={RING.radius}
            fill="none"
            strokeWidth={RING.stroke}
            strokeLinecap="round"
            strokeDasharray={CIRCUMFERENCE}
            strokeDashoffset={CIRCUMFERENCE * (1 - image.progress)}
            className="stroke-brand-mark"
          />
        </svg>
      ) : (
        <LoaderCircleIcon aria-hidden className="size-6 animate-spin text-muted motion-reduce:animate-none" />
      )}
    </span>
  )
}

interface ImageThumbProps {
  image: ComposerImage
  /** 0-based place in the list. */
  index: number
  total: number
  onMove(delta: -1 | 1): void
  onRemove(): void
  onRetry(): void
  onAlt(value: string): void
}

export function ImageThumb({ image, index, total, onMove, onRemove, onRetry, onAlt }: ImageThumbProps) {
  const { t } = useTranslation()
  const data = useData()
  const [describing, setDescribing] = useState(image.alt !== '')
  // Add description turns into the field, so the field takes the focus the button had.
  const field = useRef<HTMLInputElement>(null)
  const [focusField, setFocusField] = useState(false)
  useEffect(() => {
    if (focusField) field.current?.focus()
  }, [focusField])
  const place = index + 1
  const busy = image.status === 'processing' || image.status === 'uploading'
  const src = image.preview ?? (image.mediaId ? data.media.urlFor(image.mediaId, 'thumb') : undefined)
  const first = index === 0
  const last = index === total - 1

  return (
    <li
      data-key={image.key}
      aria-label={t('composer.images.item', { index: place, total })}
      className="flex flex-col gap-2 rounded-panel border border-line bg-bg p-2"
    >
      <div className="flex items-center gap-3">
        <div className="relative size-16 shrink-0 overflow-hidden rounded-panel bg-surface">
          {src ? (
            <img src={src} alt="" width={64} height={64} decoding="async" className="size-full object-cover" />
          ) : (
            <span className="flex size-full items-center justify-center text-muted">
              <ImageIcon aria-hidden className="size-6" />
            </span>
          )}
          {busy ? <ProgressRing image={image} /> : null}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          {image.status === 'processing' ? <p className="m-0 text-meta text-muted">{t('composer.images.processing')}</p> : null}
          {image.status === 'uploading' ? (
            <p className="m-0 text-meta text-muted">{t('composer.images.uploading', { percent: Math.round(image.progress * 100) })}</p>
          ) : null}
          {image.status === 'failed' && image.failure ? (
            <p role="alert" className="m-0 text-meta text-danger">
              {t(image.failure.key)}
            </p>
          ) : null}
          {describing && image.status !== 'failed' ? (
            <Input
              ref={field}
              dir="auto"
              value={image.alt}
              maxLength={MEDIA_LIMITS.altMax}
              aria-label={t('composer.images.description', { index: place })}
              placeholder={t('composer.images.descriptionPlaceholder')}
              onChange={(event) => onAlt(event.target.value)}
            />
          ) : null}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          data-control="earlier"
          aria-label={t('composer.images.earlier', { index: place })}
          aria-disabled={first || undefined}
          className="aria-disabled:opacity-40"
          onClick={() => !first && onMove(-1)}
        >
          <ChevronUpIcon aria-hidden className="size-5" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          data-control="later"
          aria-label={t('composer.images.later', { index: place })}
          aria-disabled={last || undefined}
          className="aria-disabled:opacity-40"
          onClick={() => !last && onMove(1)}
        >
          <ChevronDownIcon aria-hidden className="size-5" />
        </Button>
        {image.status === 'failed' && image.failure?.retry ? (
          <Button type="button" variant="secondary" onClick={onRetry}>
            {t('composer.images.retry')}
          </Button>
        ) : null}
        {!describing && image.status !== 'failed' ? (
          <Button type="button" variant="ghost" aria-expanded={false} onClick={() => (setDescribing(true), setFocusField(true))}>
            {t('composer.images.addDescription')}
          </Button>
        ) : null}
        <Button type="button" variant="ghost" size="icon" data-control="remove" className="ms-auto" aria-label={t('composer.images.remove', { index: place })} onClick={onRemove}>
          <XIcon aria-hidden className="size-5" />
        </Button>
      </div>
    </li>
  )
}
