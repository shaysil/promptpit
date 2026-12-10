import { useState } from 'react'
import { Trash2Icon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { avatarSrc } from '@shared/rules/avatar.ts'
import { textDirection } from '@shared/rules/direction.ts'
import { canDeleteComment } from '@shared/rules/permissions.ts'
import { Avatar } from '@/components/Avatar'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { ErrorState } from '@/components/DataStates'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useComments, useCurrentUser, useData } from '@/data'
import type { Comment } from '@/data/types'
import { useAuthor } from '@/features/post-card/useAuthor'
import { isolate } from '@/lib/bidi'
import { shortAgo } from '@/lib/time'
import { useUiDir } from '@/lib/useUiDir'

function CommentItem({ comment, onRemoved }: { comment: Comment; onRemoved?: () => void }) {
  const { t, i18n } = useTranslation()
  const uiDir = useUiDir()
  const data = useData()
  const me = useCurrentUser()
  const author = useAuthor(comment.authorId)
  const [confirming, setConfirming] = useState(false)
  if (!author) return <Skeleton className="h-16" />

  return (
    <article data-slot="comment" className="flex gap-2.5">
      <Avatar name={author.displayName} handle={author.handle} src={avatarSrc(author)} size={32} decorative />
      <div data-slot="comment-bubble" className="min-w-0 flex-1 rounded-panel bg-surface px-3 py-2">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <Link
            to={`/u/${encodeURIComponent(author.handle)}`}
            dir={textDirection(author.displayName, uiDir)}
            className="relative max-w-full text-label break-words hit-area"
          >
            {author.displayName}
          </Link>
          <time dateTime={comment.createdAt} className="text-small text-muted">
            {shortAgo(comment.createdAt, t, i18n.language)}
          </time>
        </div>
        <p dir={textDirection(comment.body, uiDir)} className="m-0 text-body break-words whitespace-pre-wrap">
          {comment.body}
        </p>
      </div>
      {me && canDeleteComment(me, comment) ? (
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

/** Every comment, oldest first (SPEC §6.4.3). */
export function CommentList({ postId, onRemoved }: { postId: string; onRemoved?: () => void }) {
  const { t } = useTranslation()
  const { data: comments, status, refetch } = useComments(postId)
  if (status === 'error') return <ErrorState onRetry={refetch} />
  if (!comments) {
    return (
      <div role="status" aria-label={t('comments.loading')}>
        <Skeleton className="h-16" />
      </div>
    )
  }
  if (comments.length === 0) return null
  return (
    <section aria-label={t('comments.title')} className="flex flex-col gap-3">
      <h2 className="m-0 text-label text-muted">{t('comments.title')}</h2>
      <ul className="flex flex-col gap-3">
        {comments.map((comment) => (
          <li key={comment.id}>
            <CommentItem comment={comment} onRemoved={onRemoved} />
          </li>
        ))}
      </ul>
    </section>
  )
}
