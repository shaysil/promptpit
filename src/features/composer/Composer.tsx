import { useCallback, useRef, useState, type FormEvent, type Ref } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Button } from '@/components/ui/button'
import type { PostType } from '@/data'
import { cn } from '@/lib/utils'
import { CaptionField } from './fields/CaptionField'
import { LinkField } from './fields/LinkField'
import { PromptFields } from './fields/PromptFields'
import { RepoField } from './fields/RepoField'
import { VideoField } from './fields/VideoField'
import { announcePosted } from './posted'
import { TypeSwitcher } from './TypeSwitcher'
import { useComposer } from './useComposer'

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

  return (
    <form onSubmit={(event) => void send(event)} noValidate aria-busy={composer.submitting || undefined} className="flex min-w-0 flex-col gap-4">
      <TypeSwitcher value={state.type} onChange={composer.setType} />
      <CaptionField type={state.type} fieldRef={captionRef} {...on('caption')} />
      {state.type === 'video' ? <VideoField {...on('video')} /> : null}
      {state.type === 'link' ? (
        <>
          <LinkField {...on('url')} onPreview={composer.setLinkPreview} />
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
