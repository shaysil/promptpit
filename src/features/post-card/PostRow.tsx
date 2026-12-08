import { HeartIcon, MessageCircleIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { Post } from '@shared/domain/types.ts'
import { avatarSrc } from '@shared/rules/avatar.ts'
import { textDirection } from '@shared/rules/direction.ts'
import { Avatar } from '@/components/Avatar'
import { isolate } from '@/lib/bidi'
import { shortAgo } from '@/lib/time'
import { useUiDir } from '@/lib/useUiDir'
import { cn } from '@/lib/utils'
import type { PostAuthor } from './types'

interface PostRowProps {
  post: Post
  author: PostAuthor
  /** The post page. */
  href: string
  liked: boolean
  now?: Date
  className?: string
}

type RowKind = 'prompt' | 'project' | 'note' | 'link' | 'video'

function hostOf(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, '')
  } catch {
    return url
  }
}

/** The type chip and the one mono line: the start of the prompt, the repo name or the link's host. */
function summarize(post: Post): { kind: RowKind; line?: string } {
  switch (post.type) {
    case 'prompt':
      return { kind: 'prompt', line: post.prompt.slice(0, 200).replace(/\s+/g, ' ').trim() }
    case 'link':
      return post.repo
        ? { kind: 'project', line: `${post.repo.owner}/${post.repo.name}` }
        : { kind: 'link', line: hostOf(post.url) }
    case 'video':
      return { kind: 'video', line: hostOf(post.video.url) }
    case 'text':
      return { kind: 'note' }
  }
}

/** A post as a compact row (SPEC §6.4.3, CLEAN-PASS §5). The whole row opens the post page. */
export function PostRow({ post, author, href, liked, now, className }: PostRowProps) {
  const { t, i18n } = useTranslation()
  const uiDir = useUiDir()
  const { kind, line } = summarize(post)
  return (
    <article data-slot="post-row" className={cn('relative flex min-w-0 gap-3 px-4 py-3 text-ink', className)}>
      {/* The outline is inset: the rows' card clips what sticks out. */}
      <Link
        to={href}
        aria-label={t('postCard.openPost', { name: isolate(author.displayName) })}
        className="absolute inset-0 focus-visible:-outline-offset-2"
      />
      <Avatar name={author.displayName} handle={author.handle} src={avatarSrc(author)} size={36} decorative />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex items-baseline justify-between gap-2">
          <span dir={textDirection(author.displayName, uiDir)} className="min-w-0 truncate text-label">
            {author.displayName}
          </span>
          <time dateTime={post.createdAt} className="shrink-0 text-small text-muted">
            {shortAgo(post.createdAt, t, i18n.language, now)}
          </time>
        </div>
        {post.caption ? (
          <p dir={textDirection(post.caption, uiDir)} className="truncate text-meta">
            {post.caption}
          </p>
        ) : null}
        {line ? (
          <span data-slot="mono-line" dir="ltr" className="max-w-full self-start truncate font-mono text-code text-muted">
            {line}
          </span>
        ) : null}
        <div className="mt-1 flex items-center justify-between gap-2">
          <span
            data-slot="type-chip"
            className={cn(
              'flex h-6 items-center rounded-pill px-2.5 text-small font-semibold',
              kind === 'prompt' ? 'bg-brand-soft text-brand-text' : 'bg-surface text-muted',
            )}
          >
            {t(`postCard.chip.${kind}`)}
          </span>
          <span data-slot="row-counts" className="flex items-center gap-3 text-small text-muted">
            {post.likeCount ? (
              <span className="flex items-center gap-1">
                <HeartIcon aria-hidden className={cn('size-3.5', liked && 'fill-current text-like')} />
                <span aria-hidden>{post.likeCount}</span>
                <span className="sr-only">{t('postCard.likes', { count: post.likeCount })}</span>
              </span>
            ) : null}
            {post.commentCount ? (
              <span className="flex items-center gap-1">
                <MessageCircleIcon aria-hidden className="size-3.5 rtl:-scale-x-100" />
                <span aria-hidden>{post.commentCount}</span>
                <span className="sr-only">{t('postCard.comments', { count: post.commentCount })}</span>
              </span>
            ) : null}
          </span>
        </div>
      </div>
    </article>
  )
}
