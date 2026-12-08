// The CP.3 components take plain data; these give them a post's author, the viewer's like and the actions.
import { Skeleton } from '@/components/ui/skeleton'
import { useHasLiked } from '@/data'
import type { Post, RepoRef } from '@/data/types'
import { LargeTile } from '@/features/live/LargeTile'
import { PostRow } from '@/features/post-card/PostRow'
import { PromptCard } from '@/features/post-card/PromptCard'
import type { PromptPost } from '@/features/post-card/types'
import { useAuthor } from '@/features/post-card/useAuthor'
import { useToggleLike } from '@/features/post-card/useToggleLike'
import { openExternal } from '@/lib/openExternal'

const postHref = (id: string) => `/p/${encodeURIComponent(id)}`

export function PromptItem({ post, clamp, className }: { post: PromptPost; clamp: 3 | 5; className?: string }) {
  const author = useAuthor(post.authorId)
  const liked = useHasLiked(post.id) ?? false
  const toggle = useToggleLike(post.id)

  if (!author) return <Skeleton className={`h-52 rounded-card ${className ?? ''}`} />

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
  const author = useAuthor(post.authorId)
  const liked = useHasLiked(post.id) ?? false
  if (!author) return <Skeleton className={`h-28 rounded-none ${className ?? ''}`} />
  return <PostRow post={post} author={author} href={postHref(post.id)} liked={liked} className={className} />
}

export function TileItem({ post, repo, className }: { post: Post; repo: RepoRef; className?: string }) {
  const author = useAuthor(post.authorId)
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
