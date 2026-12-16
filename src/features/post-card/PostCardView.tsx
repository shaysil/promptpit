import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import type { Post } from '@shared/domain/types.ts'
import type { Reaction } from '@shared/rules/reactions.ts'
import { cn } from '@/lib/utils'
import { ActionBar } from './ActionBar'
import { MarketChip } from '@/features/market/MarketChip'
import { Caption } from './Caption'
import { LikersLine } from './LikersLine'
import { PostBody } from './PostBody'
import { PostHeader } from './PostHeader'
import type { MarketSlots, PostAuthor } from './types'

const postHref = (id: string) => `/p/${encodeURIComponent(id)}`

interface PostCardViewProps {
  post: Post
  author: PostAuthor
  /** The viewer's reaction to the post, `null` for none. */
  reaction: Reaction | null
  /** The newest liker's name, for the likers line; without it the line shows the like count. */
  likerName?: string
  onReact: (reaction: Reaction) => void
  onToggleLike: () => void
  onOpenLikers?: () => void
  /** The post page: nothing is clamped. */
  full?: boolean
  /** On the post page, Comment and "N comments" move focus to the comment field instead of leading to the page. */
  onComment?: () => void
  /** The "more" button: only when the viewer has an action in it. */
  menu?: ReactNode
  /** Comments and the comment field of the post page, under the action bar. */
  children?: ReactNode
  /** The post page of a listing: the market panel above the body, in place of the feed's chip and title, and the usage notes under the body. */
  market?: MarketSlots
  /** Copy on a prompt or Code post worked: a listed post counts a use (MK-spec §3). */
  onCopied?: () => void
  now?: Date
  /** A repo is read from GitHub and its stale snapshot refreshed (PLAN M6.5); without it the stored repo is shown. */
  live?: boolean
  /** View code on a repo: opens the code viewer; without it the repo opens on GitHub. */
  onViewCode?: () => void
  /** Open live app on a repo: opens the live-app viewer; without it the site opens in a new tab. */
  onOpenLive?: () => void
  /** A tap on an image: opens the image viewer at it; without it the images are plain pictures. */
  onOpenImage?: (index: number) => void
  /** The first card of a page: its images load at once instead of lazily. */
  eager?: boolean
  className?: string
}

/** What Copy takes from a post: a prompt, or the code of a Code post, byte for byte. */
function copyOf(post: Post): { text: string; kind: 'prompt' | 'code' } | undefined {
  if (post.type === 'prompt') return { text: post.prompt, kind: 'prompt' }
  if (post.type === 'code') return { text: post.code, kind: 'code' }
  return undefined
}

function withCopied(copy: ReturnType<typeof copyOf>, onCopied?: () => void) {
  return copy && onCopied ? { ...copy, onCopied } : copy
}

/**
 * The post card, one form everywhere (SPEC §6.4.3, NETWORK §4): header, caption, body by type, the counts row (absent
 * with no likes and no comments) and the action bar. Full-bleed on phones: no radius, no side borders and no shadow,
 * only a 1 px `--line` above and below. No comments inside feed cards; the post page passes them as `children`.
 */
export function PostCardView({
  post,
  author,
  reaction,
  likerName,
  onReact,
  onToggleLike,
  onOpenLikers,
  full = false,
  onComment,
  menu,
  children,
  market,
  onCopied,
  now,
  live = false,
  onViewCode,
  onOpenLive,
  onOpenImage,
  eager = false,
  className,
}: PostCardViewProps) {
  const { t } = useTranslation()
  const href = postHref(post.id)
  const hasCounts = post.likeCount > 0 || post.commentCount > 0
  const commentsLabel = t('postCard.comments', { count: post.commentCount })
  const commentsStyle = 'ms-auto flex min-h-11 shrink-0 items-center text-meta text-muted'
  return (
    <article
      data-slot="post-card"
      className={cn(
        '@container flex min-w-0 flex-col rounded-card border border-line bg-bg text-ink shadow-card',
        'max-sm:rounded-none max-sm:border-x-0 max-sm:shadow-none',
        className,
      )}
    >
      <div className="flex flex-col gap-3 px-4 pt-4 pb-1">
        <PostHeader post={post} author={author} menu={menu} now={now} />
        {post.caption ? <Caption text={post.caption} /> : null}
        {market ? market.panel : post.listing ? <MarketChip postId={post.id} listing={post.listing} /> : null}
        <PostBody
          post={post}
          author={author}
          full={full}
          now={now}
          live={live}
          eager={eager || full}
          onViewCode={onViewCode}
          onOpenLive={onOpenLive}
          onOpenImage={onOpenImage}
          market={market}
        />
        {market?.notes}
      </div>
      {hasCounts ? (
        <div data-slot="counts-row" className="flex min-h-11 items-center justify-between gap-3 px-4">
          <LikersLine name={likerName} count={post.likeCount} reactions={post.topReactions} onOpen={onOpenLikers} className="min-w-0" />
          {post.commentCount > 0 ? (
            onComment ? (
              <button type="button" onClick={onComment} className={commentsStyle}>
                {commentsLabel}
              </button>
            ) : (
              <Link to={href} className={commentsStyle}>
                {commentsLabel}
              </Link>
            )
          ) : null}
        </div>
      ) : null}
      <ActionBar
        reaction={reaction}
        onReact={onReact}
        onToggleLike={onToggleLike}
        href={href}
        onComment={onComment}
        copy={market ? undefined : withCopied(copyOf(post), onCopied)}
      />
      {children ? <div className="flex flex-col gap-3 px-4 pt-2 pb-4">{children}</div> : null}
    </article>
  )
}
