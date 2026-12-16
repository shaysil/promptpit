import { useEffect, useId, useRef, useState } from 'react'
import { CheckIcon, CopyIcon, MessageCircleIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { Reaction } from '@shared/rules/reactions.ts'
import { once, prefetch, whenIdle } from '@/lib/deferred'
import { toast } from '@/lib/toast'
import { useDeferredModule } from '@/lib/useDeferred'
import { cn } from '@/lib/utils'
import { ReactionGlyph } from './ReactionGlyph'
import { useCopyText } from './useCopyText'
import { useReactionTrigger, type OpenHow } from './useReactionTrigger'

// The picker loads on the first hold, hover or key on Like, like the "more" menu; it is also fetched when the page is idle.
const loadPicker = once(() => import('./ReactionPicker'))

/** Router state of a card's Comment link: the post page then puts the focus in the comment field. */
const FOCUS_COMMENT_STATE = { focusComment: true } as const

const BUTTON =
  'flex h-11 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-panel text-label whitespace-nowrap text-muted hover:bg-surface'

interface ActionBarProps {
  /** The viewer's reaction to the post, `null` for none. */
  reaction: Reaction | null
  /** A choice from the picker (UX.4's `useReact`). */
  onReact: (reaction: Reaction) => void
  /** A tap: sets `like`, or takes any reaction away. */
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
 * and a 14/600 `--muted` label: Like (`aria-pressed`; a reaction shows its glyph and name in `--brand-text`; a hold, a hover,
 * ArrowUp or the Menu key opens the picker of six reactions, UX-spec §8.3), Comment, and on prompt and Code posts
 * Copy prompt or Copy code, which reads "Copied" for 2 s.
 */
export function ActionBar({ reaction, onReact, onToggleLike, href, onComment, copy }: ActionBarProps) {
  const { t } = useTranslation()
  // The like "pop" (SPEC §6.7, §7.3): only after the viewer's own reaction, never for a post that arrives with one.
  const [popping, setPopping] = useState(false)
  const [picking, setPicking] = useState<{ how: OpenHow; nonce: number } | null>(null)
  const likeButton = useRef<HTMLButtonElement>(null)
  const hintId = useId()
  const picker = useDeferredModule(loadPicker, () => {
    setPicking(null)
    toast.error(t('common.actionFailed'))
  })
  const Picker = picker.module?.default
  useEffect(() => whenIdle(() => prefetch(loadPicker)), [])

  function close(refocus = false) {
    setPicking(null)
    if (refocus) likeButton.current?.focus()
  }
  function choose(next: Reaction, how: 'keyboard' | 'pointer' | 'slide') {
    close(how === 'keyboard')
    // A slide ends on Like for a touch pointer: its click must not toggle.
    if (how === 'slide') swallowClick()
    // The person's own reaction again changes nothing.
    if (next === reaction) return
    setPopping(true)
    onReact(next)
  }
  const { triggerProps, swallowClick } = useReactionTrigger({
    button: likeButton,
    open: picking !== null,
    onOpen: (how) => {
      setPicking((now) => ({ how, nonce: (now?.nonce ?? 0) + 1 }))
      picker.request()
    },
    onTap: () => {
      if (reaction === null) setPopping(true)
      setPicking(null)
      onToggleLike()
    },
  })
  const label = t(reaction === null ? 'postCard.like' : `reactions.name.${reaction}`)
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
      <button
        ref={likeButton}
        type="button"
        aria-pressed={reaction !== null}
        aria-keyshortcuts="ArrowUp"
        aria-describedby={hintId}
        {...triggerProps}
        onFocus={() => prefetch(loadPicker)}
        onPointerEnter={(event) => {
          prefetch(loadPicker)
          triggerProps.onPointerEnter(event)
        }}
        className={cn(BUTTON, 'touch-manipulation [-webkit-touch-callout:none] select-none', reaction !== null && 'text-brand-text')}
      >
        <ReactionGlyph
          reaction={reaction ?? 'like'}
          size={20}
          filled={reaction !== null}
          onAnimationEnd={() => setPopping(false)}
          className={cn(reaction !== null && popping && 'motion-safe:animate-like-pop motion-reduce:animate-like-fade')}
        />
        {label}
      </button>
      <span id={hintId} className="sr-only">
        {t('reactions.hint')}
      </span>
      {Picker ? (
        <Picker
          open={picking !== null}
          how={picking?.how}
          anchor={likeButton}
          nonce={picking?.nonce ?? 0}
          current={reaction}
          onChoose={choose}
          onClose={close}
        />
      ) : null}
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
