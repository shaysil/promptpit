// The edit overlay (SPEC §6.4.4): the caption and the type's text fields of your own post. The post type can't change.
import { useEffect, useRef, useState, type FormEvent, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { canEditPost } from '@shared/rules/permissions.ts'
import type { OverlayState } from '@/app/overlay'
import { ErrorState, OfflineState } from '@/components/DataStates'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { DataError, useCurrentUser, useData, usePost } from '@/data'
import type { Post } from '@/data/types'
import { CaptionField } from '@/features/composer/fields/CaptionField'
import { LinkField } from '@/features/composer/fields/LinkField'
import { PromptFields } from '@/features/composer/fields/PromptFields'
import { buildPatch, editErrors, editState } from './edit-post'
import { refusalKey } from './refusal'

interface EditFormProps {
  post: Post
  captionRef: RefObject<HTMLTextAreaElement | null>
  /** Set while a save is on its way: the dialog does not close under it. */
  busyRef: RefObject<boolean>
  onClose(): void
}

function EditForm({ post, captionRef, busyRef, onClose }: EditFormProps) {
  const { t } = useTranslation()
  const data = useData()
  const [state, setState] = useState(() => editState(post))
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<'states.offline' | 'common.actionFailed'>()
  const errors = editErrors(state)
  const valid = Object.keys(errors).length === 0

  // The post may arrive after the dialog opened, so the field takes the focus when it appears.
  useEffect(() => captionRef.current?.focus(), [captionRef])
  // Back can close the dialog while a save is on its way: closing again then would leave the page.
  const shown = useRef(true)
  useEffect(() => {
    shown.current = true
    return () => {
      shown.current = false
      busyRef.current = false
    }
  }, [busyRef])

  const set = (name: string, value: string) => {
    setFailure(undefined)
    setState((current) =>
      name === 'caption' ? { ...current, caption: value } : { ...current, fields: { ...current.fields, [name]: value } },
    )
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!valid || busyRef.current) return
    const patch = buildPatch(post, state)
    if (Object.keys(patch).length === 0) return onClose()
    busyRef.current = true
    setSaving(true)
    setFailure(undefined)
    try {
      await data.posts.update(post.authorId, post.id, patch)
      toast.success(t('post.saved'))
    } catch (error) {
      const code = error instanceof DataError ? error.code : undefined
      const refused = code && refusalKey(code)
      if (!refused) {
        busyRef.current = false
        setSaving(false)
        setFailure(code === 'offline' ? 'states.offline' : 'common.actionFailed')
        return
      }
      toast.error(t(refused))
    }
    // It stays set: the dialog is closing, and a second tap must not send again.
    if (shown.current) onClose()
  }

  const field = (name: string) => state.fields[name] ?? ''

  return (
    <form onSubmit={(event) => void save(event)} noValidate aria-busy={saving || undefined} className="flex min-w-0 flex-col gap-4">
      <CaptionField
        type={post.type}
        value={state.caption}
        error={errors.caption}
        onChange={(value) => set('caption', value)}
        onBlur={() => {}}
        fieldRef={captionRef}
      />
      {post.type === 'link' ? (
        <LinkField value={field('url')} error={errors.url} onChange={(value) => set('url', value)} onBlur={() => {}} />
      ) : null}
      {post.type === 'prompt' ? <PromptFields field={field} errors={errors} set={set} touch={() => {}} withRepo={false} /> : null}
      {failure ? (
        <p role="alert" className="m-0 text-meta text-danger">
          {t(failure)}
        </p>
      ) : null}
      <div className="flex flex-wrap justify-end gap-3 border-t border-line pt-3">
        <Button type="button" variant="secondary" onClick={() => !busyRef.current && onClose()}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" disabled={!valid} aria-disabled={saving || undefined} className="aria-disabled:opacity-50">
          {t('common.save')}
        </Button>
      </div>
    </form>
  )
}

function EditPost({ postId, captionRef, busyRef, onClose }: Omit<EditFormProps, 'post'> & { postId: string }) {
  const { t } = useTranslation()
  const me = useCurrentUser()
  const { data: post, status, error, refetch } = usePost(postId)
  // The post as it was when the form opened: a refresh or a lost connection must not touch what is being typed.
  const [original, setOriginal] = useState<Post>()
  if (!original && post && me && canEditPost(me, post)) setOriginal(post)

  if (original) return <EditForm post={original} captionRef={captionRef} busyRef={busyRef} onClose={onClose} />
  if (status === 'offline') return <OfflineState />
  const message = post && me ? 'post.cantChange' : error?.code === 'not_found' ? 'post.notFound' : undefined
  if (message) return <p className="m-0 py-4 text-center text-muted">{t(message)}</p>
  if (status === 'error') return <ErrorState onRetry={refetch} />
  return (
    <div role="status" aria-label={t('post.loading')} className="flex flex-col gap-3">
      <Skeleton className="h-24" />
      <Skeleton className="h-11" />
    </div>
  )
}

/** A dialog over the current page, so Back closes it (SPEC §6.1). A press outside leaves it open: nothing typed is saved. */
export function EditPostDialog({ overlay, onClose }: { overlay: OverlayState; onClose(): void }) {
  const { t } = useTranslation()
  const captionRef = useRef<HTMLTextAreaElement>(null)
  const busyRef = useRef(false)
  const postId = overlay.postId ?? ''
  return (
    <Dialog open disablePointerDismissal onOpenChange={(open) => !open && !busyRef.current && onClose()}>
      <DialogContent initialFocus={captionRef} className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle>{t('post.edit')}</DialogTitle>
          <DialogDescription className="sr-only">{t('post.editDescription')}</DialogDescription>
        </DialogHeader>
        <EditPost key={postId} postId={postId} captionRef={captionRef} busyRef={busyRef} onClose={onClose} />
      </DialogContent>
    </Dialog>
  )
}
