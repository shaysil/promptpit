import { useCallback, useRef, useState, type ClipboardEvent, type DragEvent, type FormEvent, type Ref } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from '@/lib/toast'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Button } from '@/components/ui/button'
import type { PostType } from '@/data'
import { cn } from '@/lib/utils'
import { ListingFields } from '@/features/market/ListingFields'
import { CaptionField } from './fields/CaptionField'
import { CodeFields } from './fields/CodeFields'
import { ImagesField } from './fields/ImagesField'
import { LinkField } from './fields/LinkField'
import { PromptFields } from './fields/PromptFields'
import { RepoField } from './fields/RepoField'
import { VideoField } from './fields/VideoField'
import { announcePosted } from './posted'
import { TypeSwitcher } from './TypeSwitcher'
import { useComposer } from './useComposer'
import { EMPTY_LISTING } from './validate'

/** The listing field names of the form, as the composer's errors know them. */
const LISTING_FIELD = { title: 'listingTitle', category: 'listingCategory', tags: 'listingTags', notes: 'listingNotes' } as const

interface ComposerProps {
  initialType?: PostType
  /** Called after a successful post (the toast and the feed's scroll are done here) and for the Close of the screen. */
  onDone(): void
  /** The phone screen pins Post to the bottom of its white page (16 px side padding); the dialog leaves it at the end of the form. */
  pinned?: boolean
  captionRef?: Ref<HTMLTextAreaElement>
}

/** The composer form (SPEC §6.4.2), shared by the phone screen (`/compose`) and the dialog (from 640 px). */
export function Composer({ initialType, onDone, pinned, captionRef }: ComposerProps) {
  const { t } = useTranslation()
  const composer = useComposer(initialType)
  const { state, errors, setField, touch } = composer
  // The form closes on success only once: a second tap while the first answer is on its way finds this set.
  const finished = useRef(false)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [dragging, setDragging] = useState(false)
  // What the last drop said (no image in it, or a form that takes none), for the type it was dropped on.
  const [dropNote, setDropNote] = useState<{ key: 'composer.images.dropNone' | 'composer.images.dropVideo'; type: PostType }>()
  const { images } = composer
  const field = (name: string) => state.fields[name] ?? ''
  const setLiveUrl = useCallback((value: string) => setField('liveUrl', value), [setField])

  async function send(event?: FormEvent) {
    event?.preventDefault()
    if (!composer.canSubmit) return
    const post = await composer.submit()
    if (!post || finished.current) return
    finished.current = true
    toast.success(t('composer.posted'))
    announcePosted()
    onDone()
  }

  const on = (name: 'caption' | 'video' | 'url') => ({
    value: name === 'caption' ? state.caption : (state.fields[name] ?? ''),
    error: errors[name],
    onChange: (value: string) => setField(name, value),
    onBlur: () => touch(name),
  })

  // Paste (Ctrl/Cmd+V) and drop of image files work anywhere in the form (IM-spec §1). Text pasted into a field is left alone.
  const imageFiles = (list: FileList | null | undefined) => Array.from(list ?? []).filter((file) => file.type.startsWith('image/'))
  // Any file dropped on the form is ours to handle, or the browser would open it and leave the page with the draft in it.
  const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer.types).includes('Files')
  function paste(event: ClipboardEvent) {
    if (!composer.acceptsImages) return
    // Copied cells and rich text carry an image of themselves beside their text: in a field the text is what is pasted.
    const inField = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement
    if (inField && event.clipboardData.getData('text/plain') !== '') return
    const files = imageFiles(event.clipboardData.files)
    if (files.length === 0) return
    event.preventDefault()
    images.add(files)
  }
  function drop(event: DragEvent) {
    if (!hasFiles(event)) return
    event.preventDefault()
    setDragging(false)
    const type = state.type
    if (!composer.acceptsImages) return setDropNote({ key: 'composer.images.dropVideo', type })
    const files = imageFiles(event.dataTransfer.files)
    if (files.length === 0) return setDropNote({ key: 'composer.images.dropNone', type })
    setDropNote(undefined)
    images.add(files)
  }

  return (
    <form
      onSubmit={(event) => void send(event)}
      onPaste={paste}
      onDragOver={(event) => {
        if (!hasFiles(event)) return
        event.preventDefault()
        setDragging(composer.acceptsImages)
      }}
      onDragLeave={(event) => !event.currentTarget.contains(event.relatedTarget as Node | null) && setDragging(false)}
      onDrop={drop}
      noValidate
      aria-busy={composer.submitting || undefined}
      data-dragging={dragging || undefined}
      className="flex min-w-0 flex-col gap-4 data-dragging:rounded-panel data-dragging:outline-2 data-dragging:outline-dashed data-dragging:outline-offset-4 data-dragging:outline-brand-line"
    >
      <TypeSwitcher value={state.type} onChange={composer.setType} />
      <CaptionField type={state.type} fieldRef={captionRef} {...on('caption')} />
      {state.type === 'video' ? <VideoField {...on('video')} /> : null}
      {state.type === 'link' ? (
        <>
          <LinkField {...on('url')} preview />
          <RepoField
            value={field('url')}
            onChange={(value) => setField('url', value)}
            onBlur={() => touch('url')}
            liveUrl={field('liveUrl')}
            liveError={errors.liveUrl}
            onLiveUrlChange={setLiveUrl}
            onLiveUrlBlur={() => touch('liveUrl')}
            onLiveDetected={composer.setLiveDetected}
          />
        </>
      ) : null}
      {state.type === 'prompt' ? <PromptFields field={field} errors={errors} set={setField} touch={touch} onLiveDetected={composer.setLiveDetected} /> : null}
      {state.type === 'code' ? <CodeFields field={field} errors={errors} set={setField} touch={touch} /> : null}
      {composer.acceptsImages ? (
        <ImagesField
          type={state.type}
          images={images.images}
          limitHit={images.limitHit}
          onAdd={(files) => void images.add(files)}
          onFull={images.notifyFull}
          onRemove={images.remove}
          onMove={images.move}
          onAlt={images.setAlt}
          onRetry={images.retry}
        />
      ) : null}
      {composer.listable ? (
        <ListingFields
          value={state.listing ?? EMPTY_LISTING}
          onChange={composer.setListing}
          isTemplate={composer.isTemplate}
          errors={{ title: errors.listingTitle, category: errors.listingCategory, tags: errors.listingTags, notes: errors.listingNotes }}
          touch={(name) => touch(LISTING_FIELD[name])}
        />
      ) : null}
      {composer.typeHint ? (
        <p role="status" className="m-0 text-meta text-muted">
          {t('composer.type.removeImagesFirst')}
        </p>
      ) : null}
      {dropNote && dropNote.type === state.type ? (
        <p role="status" className="m-0 text-meta text-danger">
          {t(dropNote.key)}
        </p>
      ) : null}
      {composer.failure ? (
        <p role="alert" className="m-0 text-meta text-danger">
          {t(composer.failure)}
        </p>
      ) : null}
      <div
        className={cn(
          'flex flex-wrap items-center justify-end gap-x-3 gap-y-2 border-t border-line pt-3',
          pinned && 'sticky bottom-0 z-10 -mx-4 bg-bg px-4 pb-3',
        )}
      >
        <p
          aria-live="polite"
          className={cn('m-0 me-auto text-meta', pinned && 'basis-full empty:basis-0', composer.draftStatus === 'quota' ? 'text-danger' : 'text-muted')}
        >
          {composer.draftStatus === 'saved' ? t('composer.draft.saved') : composer.draftStatus === 'quota' ? t('composer.draft.quota') : ''}
        </p>
        {composer.hasContent ? (
          <Button type="button" variant="secondary" onClick={() => setConfirmDiscard(true)}>
            {t('composer.draft.discard')}
          </Button>
        ) : null}
        <Button type="submit" disabled={!composer.canSubmit}>
          {t('composer.post')}
        </Button>
      </div>
      <ConfirmDialog
        open={confirmDiscard}
        title={t('composer.draft.discardTitle')}
        body={t('composer.draft.discardBody')}
        confirmLabel={t('composer.draft.discardConfirm')}
        tone="danger"
        onConfirm={async () => {
          await composer.discard()
          onDone()
        }}
        onOpenChange={setConfirmDiscard}
      />
    </form>
  )
}
