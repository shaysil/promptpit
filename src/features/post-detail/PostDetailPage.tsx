import { useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { ArrowLeftIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { ErrorState, OfflineState } from '@/components/DataStates'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useHasLiked, useLatestLiker, usePost } from '@/data'
import type { Post } from '@/data/types'
import { CommentComposer } from '@/features/engagement/CommentComposer'
import { CommentList } from '@/features/engagement/CommentList'
import { Caption } from '@/features/post-card/Caption'
import { LikersLine } from '@/features/post-card/LikersLine'
import { CommentButton, LikeButton } from '@/features/post-card/PostActions'
import { PostBody } from '@/features/post-card/PostBody'
import { PostHeader } from '@/features/post-card/PostHeader'
import { useAuthor } from '@/features/post-card/useAuthor'
import { useToggleLike } from '@/features/post-card/useToggleLike'

/** Back to where the person came from; opened directly, to the feed. */
function BackLink() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const inApp = useLocation().key !== 'default'
  function back(event: MouseEvent) {
    if (!inApp || event.metaKey || event.ctrlKey || event.shiftKey) return
    event.preventDefault()
    void navigate(-1)
  }
  return (
    <Link to="/" onClick={back} className="mb-1 inline-flex h-11 min-w-11 items-center gap-2 text-label text-brand-text">
      <ArrowLeftIcon aria-hidden className="size-4 rtl:-scale-x-100" />
      {t('common.back')}
    </Link>
  )
}

function PostSkeleton() {
  const { t } = useTranslation()
  return (
    <div role="status" aria-label={t('post.loading')}>
      <Card className="flex flex-col gap-3">
        <div className="flex items-center gap-2.5">
          <Skeleton className="size-11 rounded-pill" />
          <Skeleton className="h-4 w-40" />
        </div>
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-40" />
      </Card>
    </div>
  )
}

interface PostCardProps {
  post: Post
  draft: string
  onDraft(value: string): void
}

function PostCard({ post, draft, onDraft }: PostCardProps) {
  const author = useAuthor(post.authorId)
  const liked = useHasLiked(post.id) ?? false
  const liker = useLatestLiker(post.id)
  const toggle = useToggleLike(post.id)
  const field = useRef<HTMLTextAreaElement>(null)
  if (!author) return <PostSkeleton />

  return (
    <Card as="article" data-slot="post-card" className="@container flex min-w-0 flex-col gap-3">
      <PostHeader post={post} author={author} />
      {post.caption ? <Caption text={post.caption} /> : null}
      <PostBody post={post} />
      <div className="flex items-center gap-1 border-t border-line pt-1">
        <LikeButton count={post.likeCount} liked={liked} onToggle={toggle} />
        <CommentButton count={post.commentCount} onClick={() => field.current?.focus()} />
        {liker ? (
          <LikersLine name={liker.displayName} count={post.likeCount} className="ms-auto min-w-0 justify-end text-end" />
        ) : null}
      </div>
      <CommentList postId={post.id} onRemoved={() => field.current?.focus()} />
      <CommentComposer postId={post.id} value={draft} onChange={onDraft} fieldRef={field} />
    </Card>
  )
}

/** One post, whole (SPEC §6.4.3, CLEAN-PASS §5). Keyed by id, so nothing carries over to another post. */
function PostView({ postId }: { postId: string }) {
  const { t } = useTranslation()
  const { data: post, status, error, refetch } = usePost(postId)
  const [draft, setDraft] = useState('')

  let content: ReactNode
  if (post) content = <PostCard post={post} draft={draft} onDraft={setDraft} />
  else if (status === 'offline') content = <OfflineState />
  else if (error?.code === 'not_found') {
    content = (
      <div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
        <p className="text-muted">{t('post.notFound')}</p>
        <Link to="/" className="inline-flex h-11 items-center text-label text-brand-text">
          {t('post.home')}
        </Link>
      </div>
    )
  } else if (status === 'error') content = <ErrorState onRetry={refetch} />
  else content = <PostSkeleton />

  return (
    <div className="mx-auto w-full max-w-[720px]">
      <h1 className="sr-only">{t('postDetail.title')}</h1>
      <BackLink />
      {content}
    </div>
  )
}

export function PostDetailPage() {
  const { postId = '' } = useParams()
  return <PostView key={postId} postId={postId} />
}
