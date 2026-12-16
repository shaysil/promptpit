// The edit overlay (SPEC §6.4.4): the caption and the type's text fields of your own post. The post type can't change.
import { useEffect, useMemo, useRef, useState, type FormEvent, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from '@/lib/toast'
import { canEditPost } from '@shared/rules/permissions.ts'
import type { OverlayState } from '@/app/overlay'
import { ErrorState, OfflineState } from '@/components/DataStates'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { DataError, useData, usePost, useSession } from '@/data'
import type { Post } from '@/data/types'
import { useHandleOf } from '@/components/mentions/useMentionState'
import { CaptionField } from '@/features/composer/fields/CaptionField'
import { CodeFields } from '@/features/composer/fields/CodeFields'
import { ImagesField } from '@/features/composer/fields/ImagesField'
import { LinkField } from '@/features/composer/fields/LinkField'
import { PromptFields } from '@/features/composer/fields/PromptFields'
import { useImages } from '@/features/composer/useImages'
import { buildPatch, editErrors, editState, editsImages } from './edit-post'
import { refusalKey } from './refusal'

interface EditFormProps {
  post: Post
  /** The signed-in person, as the form opened: going offline hides who it is. */
  actorId: string
  captionRef: RefObject<HTMLTextAreaElement | null>
  /** Set while a save is on its way: the dialog does not close under it. */
  busyRef: RefObject<boolean>
  onClose(): void
}

function EditForm({ post, actorId, captionRef, busyRef, onClose }: EditFormProps) {
  const { t } = useTranslation()
  const data = useData()
  const [initial] = useState(() => editState(post))
  const [typed, setState] = useState(initial)
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<'states.offline' | 'common.actionFailed'>()
  const imgs = useImages({ initial: initial.images, onChange: () => setFailure(undefined) })
  const state = useMemo(() => ({ ...typed, images: imgs.images }), [typed, imgs.images])
  const handleOf = useHandleOf()
  const errors = editErrors(state, handleOf)
  const valid = Object.keys(errors).length === 0

  // The post may arrive after the dialog opened, so the field takes the focus when it appears.
  useEffect(() => captionRef.current?.focus(), [captionRef])
  // Back can close the dialog while a save is on its way: closing again then would leave the page.
  const shown = useRef(true)
  // The save on its way (true when it worked): Back can close the dialog before the answer, and the images that save
  // attaches must not be deleted meanwhile.
  const pendingSave = useRef<Promise<boolean>>(undefined)
  const { removeUnused } = imgs
  useEffect(() => {
    shown.current = true
    return () => {
      shown.current = false
      busyRef.current = false
      // Closed without saving, or the save failed: what was uploaded here is not on the post, so it is deleted.
      const attempt = pendingSave.current
      if (!attempt) removeUnused(new Set())
      else void attempt.then((ok) => ok || removeUnused(new Set()))
    }
  }, [busyRef, removeUnused])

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
      const attempt = data.posts.update(actorId, post.id, patch)
      pendingSave.current = attempt.then(() => true, () => false)
      await attempt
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
      {post.type === 'code' ? <CodeFields field={field} errors={errors} set={set} touch={() => {}} /> : null}
      {editsImages(post.type) ? (
        <ImagesField
          type={post.type}
          images={imgs.images}
          limitHit={imgs.limitHit}
          onAdd={(files) => void imgs.add(files)}
          onFull={imgs.notifyFull}
          onRemove={imgs.remove}
          onMove={imgs.move}
          onAlt={imgs.setAlt}
          onRetry={imgs.retry}
        />
      ) : null}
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

function Notice({ message }: { message: 'post.cantChange' | 'post.notFound' }) {
  const { t } = useTranslation()
  return <p className="m-0 py-4 text-center text-muted">{t(message)}</p>
}

type EditPostProps = Pick<EditFormProps, 'captionRef' | 'busyRef' | 'onClose'> & { postId: string }

function EditPost({ postId, captionRef, busyRef, onClose }: EditPostProps) {
  const { t } = useTranslation()
  const session = useSession()
  const me = session.data?.user
  const { data: post, status, error, refetch } = usePost(postId)
  // The post as it was when the form opened: a refresh or a lost connection must not touch what is being typed.
  const [opened, setOpened] = useState<{ post: Post; actorId: string }>()
  if (!opened && post && me && canEditPost(me, post)) setOpened({ post, actorId: me.id })

  if (opened) return <EditForm {...opened} captionRef={captionRef} busyRef={busyRef} onClose={onClose} />
  if (status === 'offline') return <OfflineState />
  // Signed out, the post is never read, so waiting for it would not end.
  if (post || (session.status === 'ready' && !me)) return <Notice message="post.cantChange" />
  if (error?.code === 'not_found') return <Notice message="post.notFound" />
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
  const { postId } = overlay
  return (
    <Dialog open disablePointerDismissal onOpenChange={(open) => !open && !busyRef.current && onClose()}>
      <DialogContent initialFocus={captionRef} className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle>{t('post.edit')}</DialogTitle>
          <DialogDescription className="sr-only">{t('post.editDescription')}</DialogDescription>
        </DialogHeader>
        {postId ? (
          <EditPost key={postId} postId={postId} captionRef={captionRef} busyRef={busyRef} onClose={onClose} />
        ) : (
          <Notice message="post.notFound" />
        )}
      </DialogContent>
    </Dialog>
  )
}
