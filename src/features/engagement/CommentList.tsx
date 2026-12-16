import { useTranslation } from 'react-i18next'
import { ErrorState } from '@/components/DataStates'
import { Skeleton } from '@/components/ui/skeleton'
import { useComments } from '@/data/screen-hooks'
import { CommentItem } from './CommentItem'
import { useCommentAnchor } from './commentAnchor'

/** Every comment, oldest first (SPEC §6.4.3). */
export function CommentList({ postId, onRemoved }: { postId: string; onRemoved?: () => void }) {
  const { t } = useTranslation()
  const { data: comments, status, refetch } = useComments(postId)
  const marked = useCommentAnchor(comments?.map((comment) => comment.id))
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
            <CommentItem comment={comment} onRemoved={onRemoved} highlighted={comment.id === marked} />
          </li>
        ))}
      </ul>
    </section>
  )
}
