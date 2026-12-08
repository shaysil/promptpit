import { HeartIcon, MessageCircleIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { cn } from '@/lib/utils'

// `relative z-10`: above a card's stretched link, which would otherwise take the tap.
const TARGET = 'relative z-10 flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-pill px-2 text-label text-muted'

/** Like with its count (hidden at 0); a liked post has a filled violet heart (SPEC §6.4.3). */
export function LikeButton({ count, liked, onToggle }: { count: number; liked: boolean; onToggle: () => void }) {
  const { t } = useTranslation()
  return (
    <button
      type="button"
      aria-pressed={liked}
      aria-label={count ? t('postCard.likeLabel', { count }) : t('postCard.like')}
      onClick={onToggle}
      className={TARGET}
    >
      <HeartIcon aria-hidden className={cn('size-5', liked && 'fill-current text-like')} />
      {count ? <span>{count}</span> : null}
    </button>
  )
}

/** The post page's Comment button: it goes to the comment field. */
export function CommentButton({ count, onClick }: { count: number; onClick: () => void }) {
  const { t } = useTranslation()
  return (
    <button type="button" onClick={onClick} aria-label={count ? t('postCard.commentLabel', { count }) : t('postCard.comment')} className={TARGET}>
      <MessageCircleIcon aria-hidden className="size-5 rtl:-scale-x-100" />
      {count ? <span>{count}</span> : null}
    </button>
  )
}

/** Comment with its count (hidden at 0); it opens the post page. */
export function CommentLink({ count, href }: { count: number; href: string }) {
  const { t } = useTranslation()
  return (
    <Link to={href} aria-label={count ? t('postCard.commentLabel', { count }) : t('postCard.comment')} className={TARGET}>
      <MessageCircleIcon aria-hidden className="size-5 rtl:-scale-x-100" />
      {count ? <span>{count}</span> : null}
    </Link>
  )
}
