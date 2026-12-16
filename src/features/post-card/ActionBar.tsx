import { useState } from 'react'
import { CheckIcon, CopyIcon, HeartIcon, MessageCircleIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { cn } from '@/lib/utils'
import { useCopyText } from './useCopyText'

/** Router state of a card's Comment link: the post page then puts the focus in the comment field. */
const FOCUS_COMMENT_STATE = { focusComment: true } as const

const BUTTON =
  'flex h-11 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-panel text-label whitespace-nowrap text-muted hover:bg-surface'

interface ActionBarProps {
  liked: boolean
  onToggleLike: () => void
  /** The post page; on the post page itself, `onComment` moves focus to the comment field instead. */
  href: string
  onComment?: () => void
  /** The text of a prompt or Code post: adds Copy prompt or Copy code. `onCopied` runs after a copy that worked. */
  copy?: { text: string; kind: 'prompt' | 'code'; onCopied?: () => void }
}

function CopyText({ text, kind, onCopied }: NonNullable<ActionBarProps['copy']>) {
  const { t } = useTranslation()
  const { copied, copy } = useCopyText(text, kind, onCopied)
  const Icon = copied ? CheckIcon : CopyIcon
  return (
    <div className="contents">
      {/* A short visible label (a third of a phone is narrow); the full action is the accessible name. */}
      <button type="button" onClick={copy} aria-label={copied ? undefined : t(`postCard.${kind}.copy`)} className={BUTTON}>
        <Icon aria-hidden className="size-5 shrink-0" />
        <span className="min-w-0 truncate">{copied ? t(`postCard.${kind}.copied`) : t(`postCard.${kind}.copyButton`)}</span>
      </button>
      <span className="sr-only" role="status" aria-live="polite">
        {copied ? t(`postCard.${kind}.copied`) : ''}
      </span>
    </div>
  )
}

/**
 * The card's action bar (NETWORK §4): a 1 px `--line` on top, inset 8 px, equal-width 44 px buttons with a 20 px icon
 * and a 14/600 `--muted` label: Like (`aria-pressed`; liked is filled `--brand-text`), Comment, and on prompt and Code posts
 * Copy prompt or Copy code, which reads "Copied" for 2 s.
 */
export function ActionBar({ liked, onToggleLike, href, onComment, copy }: ActionBarProps) {
  const { t } = useTranslation()
  // The like "pop" (SPEC §6.7, §7.3): only after the viewer's own like, never for a post that arrives liked.
  const [popping, setPopping] = useState(false)
  function like() {
    if (!liked) setPopping(true)
    onToggleLike()
  }
  const comment = (
    <>
      <MessageCircleIcon aria-hidden className="size-5 rtl:-scale-x-100" />
      {t('postCard.comment')}
    </>
  )
  return (
    <div
      data-slot="action-bar"
      className={cn('relative mx-2 grid border-t border-line py-1', copy === undefined ? 'grid-cols-2' : 'grid-cols-3')}
    >
      <button type="button" aria-pressed={liked} onClick={like} className={cn(BUTTON, liked && 'text-brand-text')}>
        <HeartIcon
          aria-hidden
          onAnimationEnd={() => setPopping(false)}
          className={cn('size-5', liked && 'fill-current', liked && popping && 'motion-safe:animate-like-pop motion-reduce:animate-like-fade')}
        />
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
      {copy ? <CopyText {...copy} /> : null}
    </div>
  )
}
