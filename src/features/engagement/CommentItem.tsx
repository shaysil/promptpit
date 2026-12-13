import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { PencilIcon, Trash2Icon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { avatarSources } from '@shared/rules/avatar.ts'
import { textDirection } from '@shared/rules/direction.ts'
import { canDeleteComment, canEditComment } from '@shared/rules/permissions.ts'
import { Avatar } from '@/components/Avatar'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { MentionText } from '@/components/mentions/MentionText'
import { useHandleOf } from '@/components/mentions/useMentionState'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useCurrentUser, useData } from '@/data'
import type { Comment } from '@/data/types'
import { useAuthor } from '@/features/post-card/useAuthor'
import { isolate } from '@/lib/bidi'
import { shortAgo } from '@/lib/time'
import { useUiDir } from '@/lib/useUiDir'
import { CommentCounter, CommentField } from './CommentField'
import { commentAnchor } from './commentAnchor'
import { commentErrorKey, commentLength } from './commentText'

interface EditFormProps {
  comment: Comment
  onDone(): void
}

/** The comment's text in the one comment field, with Cancel and Save; Escape cancels and a failed save keeps the text. */
function CommentEditForm({ comment, onDone }: EditFormProps) {
  const { t } = useTranslation()
  const data = useData()
  const me = useCurrentUser()
  const handleOf = useHandleOf()
  const [value, setValue] = useState(comment.body)
  const [saving, setSaving] = useState(false)
  const inFlight = useRef(false)
  const [failure, setFailure] = useState<ReturnType<typeof commentErrorKey>>()
  const ready = Boolean(me) && value.trim().length > 0 && !commentLength(value, handleOf).tooLong && !saving

  // Focus once, with the caret after the text.
  const focusAtEnd = useCallback((el: HTMLTextAreaElement | null) => {
    if (!el) return
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
  }, [])

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!ready || inFlight.current) return
    const body = value.trim()
    if (body === comment.body) return onDone()
    inFlight.current = true
    setSaving(true)
    setFailure(undefined)
    try {
      await data.comments.edit(me!.id, comment.id, body)
      onDone()
    } catch (error) {
      setFailure(commentErrorKey(error))
      setSaving(false)
    }
    inFlight.current = false
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== 'Escape' || saving) return
    event.preventDefault()
    onDone()
  }

  return (
    <form onSubmit={(event) => void save(event)} className="mt-1 flex flex-col gap-2">
      <CommentField
        ref={focusAtEnd}
        value={value}
        onChange={setValue}
        sending={saving}
        aria-label={t('comments.editField')}
        onKeyDown={onKeyDown}
      />
      <CommentCounter value={value} />
      {failure ? (
        <p role="alert" className="m-0 text-meta text-danger">
          {t(failure)}
        </p>
      ) : null}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="secondary" size="sm" disabled={saving} onClick={onDone}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" size="sm" disabled={!ready}>
          {t('common.save')}
        </Button>
      </div>
    </form>
  )
}

/**
 * One comment (NETWORK §7): avatar 32 and a `--surface` bubble with the name, time, "edited" and the text. The author
 * edits it in place; the author or an admin deletes it after a confirmation (SPEC §6.4.3, §6.12).
 */
export function CommentItem({
  comment,
  onRemoved,
  highlighted = false,
}: {
  comment: Comment
  onRemoved?: () => void
  /** A mention alert opened this comment (`/p/:postId#c-<id>`): its bubble is marked for a moment (IM-spec §6). */
  highlighted?: boolean
}) {
  const { t, i18n } = useTranslation()
  const uiDir = useUiDir()
  const data = useData()
  const me = useCurrentUser()
  const author = useAuthor(comment.authorId)
  const [confirming, setConfirming] = useState(false)
  const [editing, setEditing] = useState(false)
  const editButton = useRef<HTMLButtonElement>(null)
  const refocus = useRef(false)

  // Leaving the edit (saved or cancelled): focus goes back to Edit, which has just reappeared.
  useEffect(() => {
    if (!editing && refocus.current) {
      refocus.current = false
      editButton.current?.focus()
    }
  }, [editing])

  if (!author) return <Skeleton className="h-16" />
  const canEdit = Boolean(me && canEditComment(me, comment))
  const canDelete = Boolean(me && canDeleteComment(me, comment))

  function stopEditing() {
    refocus.current = true
    setEditing(false)
  }

  return (
    <article
      id={commentAnchor(comment.id)}
      aria-labelledby={`${commentAnchor(comment.id)}-author`}
      data-slot="comment"
      tabIndex={-1}
      className="flex scroll-mt-20 gap-2.5 outline-offset-2 outline-focus focus-visible:outline-2"
    >
      <Avatar name={author.displayName} handle={author.handle} {...avatarSources(author)} size={32} decorative />
      <div
        data-slot="comment-bubble"
        data-highlighted={highlighted ? 'true' : undefined}
        className="min-w-0 flex-1 rounded-panel bg-surface px-3 py-2 transition-colors duration-700 motion-reduce:transition-none data-[highlighted=true]:bg-brand-soft"
      >
        <div className="flex flex-wrap items-baseline gap-x-2">
          <Link
            id={`${commentAnchor(comment.id)}-author`}
            to={`/u/${encodeURIComponent(author.handle)}`}
            dir={textDirection(author.displayName, uiDir)}
            className="relative max-w-full text-label break-words hit-area"
          >
            {author.displayName}
          </Link>
          <time dateTime={comment.createdAt} className="text-small text-muted">
            {shortAgo(comment.createdAt, t, i18n.language)}
          </time>
          {comment.editedAt ? <span className="text-small text-muted">{t('comments.edited')}</span> : null}
        </div>
        {editing ? (
          <CommentEditForm comment={comment} onDone={stopEditing} />
        ) : (
          <p dir={textDirection(comment.body, uiDir)} className="m-0 text-body break-words whitespace-pre-wrap">
            <MentionText text={comment.body} />
          </p>
        )}
      </div>
      {!editing && canEdit ? (
        <Button
          ref={editButton}
          variant="ghost"
          size="icon"
          className="shrink-0 text-muted"
          aria-label={t('comments.edit')}
          onClick={() => setEditing(true)}
        >
          <PencilIcon aria-hidden />
        </Button>
      ) : null}
      {!editing && me && canDelete ? (
        <>
          <Button
            variant="ghost"
            size="icon"
            className="shrink-0 text-muted"
            aria-label={t('comments.delete', { name: isolate(author.displayName) })}
            onClick={() => setConfirming(true)}
          >
            <Trash2Icon aria-hidden />
          </Button>
          <ConfirmDialog
            open={confirming}
            onOpenChange={setConfirming}
            title={t('comments.deleteTitle')}
            confirmLabel={t('common.delete')}
            tone="danger"
            onConfirm={async () => {
              await data.comments.remove(me.id, comment.id)
              onRemoved?.()
            }}
          />
        </>
      ) : null}
    </article>
  )
}
