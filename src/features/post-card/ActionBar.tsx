import { CheckIcon, CopyIcon, HeartIcon, MessageCircleIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { cn } from '@/lib/utils'
import { useCopyPrompt } from './useCopyPrompt'

/** Router state of a card's Comment link: the post page then puts the focus in the comment field. */
const FOCUS_COMMENT_STATE = { focusComment: true } as const

const BUTTON =
  'flex h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-panel px-1 text-label whitespace-nowrap text-muted hover:bg-surface'

interface ActionBarProps {
  liked: boolean
  onToggleLike: () => void
  /** The post page; on the post page itself, `onComment` moves focus to the comment field instead. */
  href: string
  onComment?: () => void
  /** The prompt, on prompt posts: adds Copy prompt. */
  prompt?: string
}

function CopyPrompt({ prompt }: { prompt: string }) {
  const { t } = useTranslation()
  const { copied, copy } = useCopyPrompt(prompt)
  const Icon = copied ? CheckIcon : CopyIcon
  return (
    <div className="contents">
      <button type="button" onClick={copy} className={BUTTON}>
        <Icon aria-hidden className="size-5" />
        {copied ? t('postCard.prompt.copied') : t('postCard.prompt.copy')}
      </button>
      <span className="sr-only" role="status" aria-live="polite">
        {copied ? t('postCard.prompt.copied') : ''}
      </span>
    </div>
  )
}

/**
 * The card's action bar (NETWORK §4): a 1 px `--line` on top, inset 8 px, equal-width 44 px buttons with a 20 px icon
 * and a 14/600 `--muted` label: Like (`aria-pressed`; liked is filled `--brand-text`), Comment, and on prompt posts
 * Copy prompt, which reads "Copied" for 2 s.
 */
export function ActionBar({ liked, onToggleLike, href, onComment, prompt }: ActionBarProps) {
  const { t } = useTranslation()
  const comment = (
    <>
      <MessageCircleIcon aria-hidden className="size-5 rtl:-scale-x-100" />
      {t('postCard.comment')}
    </>
  )
  return (
    <div
      data-slot="action-bar"
      className={cn('relative mx-2 grid gap-1 border-t border-line py-1', prompt === undefined ? 'grid-cols-2' : 'grid-cols-3')}
    >
      <button type="button" aria-pressed={liked} onClick={onToggleLike} className={cn(BUTTON, liked && 'text-brand-text')}>
        <HeartIcon aria-hidden className={cn('size-5', liked && 'fill-current')} />
        {t('postCard.like')}
      </button>
      {onComment ? (
        <button type="button" onClick={onComment} className={BUTTON}>
          {comment}
        </button>
      ) : (
        <Link to={href} state={FOCUS_COMMENT_STATE} className={BUTTON}>
          {comment}
        </Link>
      )}
      {prompt !== undefined ? <CopyPrompt prompt={prompt} /> : null}
    </div>
  )
}
