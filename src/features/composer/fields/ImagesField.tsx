// The images of a post form (IM-spec §1): the Add images button and the picker, a note on the limit, and one `ImageThumb`
// per image. Paste and drop are wired by the form (`Composer`), which calls the same `onAdd`.
import { useEffect, useId, useRef, useState } from 'react'
import { ImagePlusIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { MEDIA_LIMITS } from '@shared/rules/media.ts'
import { Button } from '@/components/ui/button'
import type { PostType } from '@/data'
import { ImageThumb } from '../ImageThumb'
import type { ComposerImage } from '../validate'

/** The live region is empty this long before it gets the new text. */
const ANNOUNCE_DELAY_MS = 50

export const IMAGE_ACCEPT = 'image/jpeg,image/png,image/webp,image/gif'

interface ImagesFieldProps {
  type: PostType
  images: ComposerImage[]
  /** The last pick was cut at the limit. */
  limitHit: boolean
  onAdd(files: File[]): void
  /** The Add button of a full list was pressed. */
  onFull(): void
  onRemove(key: string): void
  onMove(key: string, delta: -1 | 1): void
  onAlt(key: string, alt: string): void
  onRetry(key: string): void
}

/** Where the focus goes after a change of the list: a control of an image, or the Add images button when none is left. */
interface Focus {
  key: string | undefined
  control: 'earlier' | 'later' | 'remove'
}

export function ImagesField({ type, images, limitHit, onAdd, onFull, onRemove, onMove, onAlt, onRetry }: ImagesFieldProps) {
  const { t } = useTranslation()
  const labelId = useId()
  const hintId = useId()
  const input = useRef<HTMLInputElement>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const [announcement, setAnnouncement] = useState('')
  const focusAfter = useRef<Focus>(undefined)
  const announceTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(announceTimer.current), [])
  const full = images.length >= MEDIA_LIMITS.maxImages
  const screenshots = type === 'prompt' || type === 'link' || type === 'code'
  const waiting = images.some((image) => image.status === 'processing' || image.status === 'uploading')

  // The moved image has a new place in the list: its button keeps the focus (an edge button is not enabled, so the other one).
  // After a removal the control that had the focus is gone: the next image's Remove takes it, else the previous one's, else Add images.
  useEffect(() => {
    const focus = focusAfter.current
    if (!focus) return
    focusAfter.current = undefined
    const row = Array.from(list.current?.children ?? []).find((item) => item.getAttribute('data-key') === focus.key)
    if (!row) return addButton.current?.focus()
    const wanted = row.querySelector<HTMLElement>(`[data-control="${focus.control}"]`)
    const other = row.querySelector<HTMLElement>(`[data-control="${focus.control === 'later' ? 'earlier' : 'later'}"]`)
    ;(wanted?.getAttribute('aria-disabled') === 'true' ? other : wanted)?.focus()
  }, [images])

  function move(key: string, delta: -1 | 1) {
    const from = images.findIndex((image) => image.key === key)
    const to = from + delta
    if (from < 0 || to < 0 || to >= images.length) return
    onMove(key, delta)
    // Cleared first: the same words twice in a row are not announced again by a live region.
    setAnnouncement('')
    clearTimeout(announceTimer.current)
    const text = t('composer.images.moved', { index: to + 1, total: images.length })
    announceTimer.current = setTimeout(() => setAnnouncement(text), ANNOUNCE_DELAY_MS)
    focusAfter.current = { key, control: delta < 0 ? 'earlier' : 'later' }
  }

  function remove(key: string) {
    const at = images.findIndex((image) => image.key === key)
    focusAfter.current = { key: (images[at + 1] ?? images[at - 1])?.key, control: 'remove' }
    onRemove(key)
  }

  return (
    <div role="group" aria-labelledby={labelId} aria-describedby={hintId} className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-col gap-0.5">
        <span id={labelId} className="text-label text-ink">
          {t(screenshots ? 'composer.images.screenshots' : 'composer.images.label')}
        </span>
        <p id={hintId} className="m-0 text-meta text-muted">
          {t(screenshots ? 'composer.images.hint' : 'composer.images.hintRequired', { max: MEDIA_LIMITS.maxImages })}
        </p>
      </div>
      {images.length > 0 ? (
        <ul ref={list} className="m-0 flex list-none flex-col gap-2 p-0">
          {images.map((image, index) => (
            <ImageThumb
              key={image.key}
              image={image}
              index={index}
              total={images.length}
              onMove={(delta) => move(image.key, delta)}
              onRemove={() => remove(image.key)}
              onRetry={() => onRetry(image.key)}
              onAlt={(alt) => onAlt(image.key, alt)}
            />
          ))}
        </ul>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <Button ref={addButton} type="button" variant="secondary" onClick={() => (full ? onFull() : input.current?.click())}>
          <ImagePlusIcon aria-hidden className="size-4" />
          {t('composer.images.add')}
        </Button>
        {waiting ? <p className="m-0 text-meta text-muted">{t('composer.images.waiting')}</p> : null}
      </div>
      {limitHit ? (
        <p role="status" className="m-0 text-meta text-danger">
          {t('composer.images.max', { max: MEDIA_LIMITS.maxImages })}
        </p>
      ) : null}
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
      <input
        ref={input}
        type="file"
        accept={IMAGE_ACCEPT}
        multiple
        tabIndex={-1}
        aria-hidden
        className="sr-only"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? [])
          // The same file can be picked again after it was removed.
          event.target.value = ''
          if (files.length > 0) onAdd(files)
        }}
      />
    </div>
  )
}
