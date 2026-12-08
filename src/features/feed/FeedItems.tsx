// The CP.3 components take plain data; these give them a post's author, the viewer's like and the actions.
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Skeleton } from '@/components/ui/skeleton'
import { DataError, useCurrentUser, useData, useHasLiked, useUser } from '@/data'
import type { Post, RepoRef } from '@/data/types'
import { LargeTile } from '@/features/live/LargeTile'
import { PostRow } from '@/features/post-card/PostRow'
import { PromptCard } from '@/features/post-card/PromptCard'
import type { PostAuthor, PromptPost } from '@/features/post-card/types'

const postHref = (id: string) => `/p/${encodeURIComponent(id)}`

/** `undefined` while loading. A person who cannot be read still has a card, with a stand-in name. */
function useAuthor(post: Post): PostAuthor | undefined {
  const { t } = useTranslation()
  const { data, status } = useUser(post.authorId)
  if (data) return data
  return status === 'loading' ? undefined : { displayName: t('feed.unknownAuthor'), handle: post.authorId }
}

function openExternal(url: string) {
  window.open(url, '_blank', 'noopener,noreferrer')
}

export function PromptItem({ post, clamp, className }: { post: PromptPost; clamp: 3 | 5; className?: string }) {
  const { t } = useTranslation()
  const data = useData()
  const me = useCurrentUser()
  const author = useAuthor(post)
  const liked = useHasLiked(post.id) ?? false

  if (!author) return <Skeleton className={`h-52 rounded-card ${className ?? ''}`} />

  const toggle = () => {
    if (!me) return
    data.likes.toggle(me.id, post.id).catch((error: unknown) => {
      const offline = error instanceof DataError && error.code === 'offline'
      toast.error(t(offline ? 'auth.error.offline' : 'common.actionFailed'))
    })
  }

  return (
    <PromptCard
      post={post}
      author={author}
      href={postHref(post.id)}
      liked={liked}
      onToggleLike={toggle}
      clamp={clamp}
      className={className}
    />
  )
}

export function RowItem({ post, className }: { post: Post; className?: string }) {
  const author = useAuthor(post)
  const liked = useHasLiked(post.id) ?? false
  if (!author) return <Skeleton className={`h-28 rounded-none ${className ?? ''}`} />
  return <PostRow post={post} author={author} href={postHref(post.id)} liked={liked} className={className} />
}

export function TileItem({ post, repo, className }: { post: Post; repo: RepoRef; className?: string }) {
  const author = useAuthor(post)
  if (!author) return <Skeleton className={`h-48 rounded-card ${className ?? ''}`} />
  return (
    <LargeTile
      repo={repo}
      authorName={author.displayName}
      onOpenLive={() => openExternal(repo.liveUrl!)}
      onViewCode={() => openExternal(repo.url)}
      className={className}
    />
  )
}
