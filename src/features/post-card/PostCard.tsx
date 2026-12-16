// The post card with its data: the author, the viewer's like, the newest liker, the menu and the likers list.
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useOverlay } from '@/app/overlay'
import { Skeleton } from '@/components/ui/skeleton'
import { useLatestLiker, useMyReaction, useRecordUse } from '@/data'
import type { Post } from '@/data/types'
import { cn } from '@/lib/utils'
import { PostCardView } from './PostCardView'
import { PostMenu } from './PostMenu'
import type { MarketSlots } from './types'
import { useAuthor } from './useAuthor'
import { useReact } from './useReact'
import { useToggleLike } from './useToggleLike'

interface PostCardProps {
  post: Post
  /** The post page: nothing is clamped, and Comment moves focus to the comment field. */
  full?: boolean
  /** The first card of a page: its images load at once instead of lazily. */
  eager?: boolean
  onComment?: () => void
  /** After the viewer deleted this post from its menu. */
  onDeleted?: () => void
  /** The post page of a listing (MK.12): the market panel and the usage notes. */
  market?: MarketSlots
  /** What the post page puts under the action bar: the comments and the comment field. */
  children?: ReactNode
  className?: string
}

/** The card while the post or its author loads. */
export function PostCardSkeleton({ className }: { className?: string }) {
  const { t } = useTranslation()
  return (
    <div
      role="status"
      aria-label={t('post.loading')}
      className={cn('flex flex-col gap-3 rounded-card border border-line bg-bg p-4 max-sm:rounded-none max-sm:border-x-0', className)}
    >
      <div className="flex items-center gap-3">
        <Skeleton className="size-12 rounded-pill" />
        <Skeleton className="h-4 w-40" />
      </div>
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-40" />
    </div>
  )
}

/** The one post card for the feed, the profile and the post page (SPEC §6.4.3, NETWORK §4). */
export function PostCard({ post, full, eager, onComment, onDeleted, market, children, className }: PostCardProps) {
  const author = useAuthor(post.authorId)
  const reaction = useMyReaction(post.id) ?? null
  const liker = useLatestLiker(post.id)
  const react = useReact(post.id)
  const toggle = useToggleLike(post.id)
  const { open } = useOverlay()
  const recordUse = useRecordUse()
  const listed = post.listing?.listed === true

  if (!author) return <PostCardSkeleton className={className} />

  return (
    <PostCardView
      post={post}
      author={author}
      reaction={reaction}
      likerName={liker?.displayName}
      onReact={react}
      onToggleLike={toggle}
      onOpenLikers={() => open({ view: 'likers', postId: post.id })}
      full={full}
      onComment={onComment}
      menu={<PostMenu post={post} onDeleted={onDeleted} />}
      live
      onViewCode={() => {
        // The code viewer of a listing counts as a use (MK-spec §3).
        if (listed) recordUse(post.id, 'github')
        open({ view: 'code', postId: post.id })
      }}
      onCopied={listed ? () => recordUse(post.id, 'copy') : undefined}
      market={market && { ...market, template: market.template && { ...market.template, onUse: () => recordUse(post.id, 'template') } }}
      onOpenLive={() => open({ view: 'live', postId: post.id })}
      onOpenImage={(index) => open({ view: 'image', postId: post.id, index })}
      eager={eager}
      className={className}
    >
      {children}
    </PostCardView>
  )
}
