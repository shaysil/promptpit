import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { avatarSrc } from '@shared/rules/avatar.ts'
import { textDirection } from '@shared/rules/direction.ts'
import { Avatar } from '@/components/Avatar'
import { Card } from '@/components/ui/card'
import { isolate } from '@/lib/bidi'
import { shortAgo } from '@/lib/time'
import { useUiDir } from '@/lib/useUiDir'
import { cn } from '@/lib/utils'
import { CommentLink, LikeButton } from './PostActions'
import { PromptBlock } from './PromptBlock'
import type { PostAuthor, PromptPost } from './types'

interface PromptCardProps {
  post: PromptPost
  author: PostAuthor
  /** The post page. */
  href: string
  liked: boolean
  onToggleLike: () => void
  /** 5 lines on desktop, 3 in the phone shelf. */
  clamp?: 3 | 5
  now?: Date
  className?: string
}

/**
 * A prompt as a card (SPEC §6.4.3, CLEAN-PASS §5). A stretched link opens the post page; Copy, Like and Comment sit
 * above it, so they work in place.
 */
export function PromptCard({ post, author, href, liked, onToggleLike, clamp = 5, now, className }: PromptCardProps) {
  const { t, i18n } = useTranslation()
  const uiDir = useUiDir()
  return (
    <Card as="article" data-slot="prompt-card" className={cn('relative flex min-w-0 flex-col gap-2.5 p-3 pb-1', className)}>
      <Link to={href} aria-label={t('postCard.openPost', { name: isolate(author.displayName) })} className="absolute inset-0 rounded-card focus-visible:-outline-offset-2" />
      <PromptBlock prompt={post.prompt} model={post.model} clamp={clamp} copyable />
      {post.caption ? (
        <p dir={textDirection(post.caption, uiDir)} className="line-clamp-2 text-body break-words">
          {post.caption}
        </p>
      ) : null}
      <div className="mt-auto flex items-center gap-2 border-t border-line pt-1">
        <Avatar name={author.displayName} handle={author.handle} src={avatarSrc(author)} size={28} decorative />
        <span dir={textDirection(author.displayName, uiDir)} className="min-w-0 truncate text-label">
          {author.displayName}
        </span>
        <time dateTime={post.createdAt} className="shrink-0 text-meta text-muted">
          {shortAgo(post.createdAt, t, i18n.language, now)}
        </time>
        <span className="ms-auto flex shrink-0">
          <LikeButton count={post.likeCount} liked={liked} onToggle={onToggleLike} />
          <CommentLink count={post.commentCount} href={href} />
        </span>
      </div>
    </Card>
  )
}
