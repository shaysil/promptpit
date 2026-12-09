import { useState } from 'react'
import { flushSync } from 'react-dom'
import { CheckIcon, CopyIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { textDirection } from '@shared/rules/direction.ts'
import { useUiDir } from '@/lib/useUiDir'
import { cn } from '@/lib/utils'
import { useCopyPrompt } from './useCopyPrompt'
import { useOverflow } from './useOverflow'

// `feed` is the post card's preview: 6 lines, 4 on phones (NETWORK §4). 3 and 5 belong to the Shelves PromptCard.
const CLAMP_CLASS = { 3: 'line-clamp-3', 5: 'line-clamp-5', feed: 'line-clamp-4 sm:line-clamp-6', none: '' } as const

interface PromptBlockProps {
  prompt: string
  model?: string
  /** Lines shown in a preview; `none` (the post page) shows the whole prompt. `feed` adds "Show full prompt". */
  clamp?: keyof typeof CLAMP_CLASS
  /** The Shelves PromptCard's own Copy button (removed with it in MN.3); the post card copies from its action bar. */
  copyable?: boolean
  className?: string
}

/** A clamped preview drops blank lines, so it never ends on a lone ellipsis. */
const withoutBlankLines = (text: string) => text.split('\n').filter((line) => line.trim()).join('\n')

/**
 * The prompt block (NETWORK §4): `--brand-soft` with a `--brand-line` border, a header row (label, model) and the
 * prompt in DM Mono, always LTR. It has no Copy button: Copy prompt is in the post card's action bar. A `feed` clamp
 * shows "Show full prompt" only when the text is really cut off, and expands in place.
 */
export function PromptBlock({ prompt, model, clamp = 'none', copyable = false, className }: PromptBlockProps) {
  const { t } = useTranslation()
  const uiDir = useUiDir()
  const { copied, copy } = useCopyPrompt(prompt)
  const [expanded, setExpanded] = useState(false)
  const clamped = clamp !== 'none' && !expanded
  const [textRef, overflowing] = useOverflow<HTMLParagraphElement>(clamp === 'feed' && clamped, prompt)

  const Icon = copied ? CheckIcon : CopyIcon

  // The button removes itself, so the focus goes to what it revealed instead of dropping to <body>.
  function expand() {
    flushSync(() => setExpanded(true))
    textRef.current?.focus()
  }

  return (
    <div
      role="group"
      aria-label={t('postCard.prompt.label')}
      data-slot="prompt-block"
      className={cn(
        'flex min-w-0 flex-col rounded-panel border border-brand-line bg-brand-soft px-3.5 text-ink',
        copyable ? 'pb-3' : 'gap-1.5 py-3',
        className,
      )}
    >
      <div className={cn('flex items-center gap-2', copyable && 'h-11')}>
        <span className="shrink-0 text-small font-semibold text-brand-text">{t('postCard.prompt.label')}</span>
        {model ? (
          <span dir={textDirection(model, uiDir)} className="min-w-0 truncate text-small text-muted">
            {model}
          </span>
        ) : null}
        {copyable ? (
          <>
            <button
              type="button"
              onClick={copy}
              aria-label={t('postCard.prompt.copy')}
              className="relative z-10 ms-auto -me-2 flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-pill px-2 text-label text-brand-text"
            >
              <Icon className="size-4" aria-hidden />
              {copied ? t('postCard.prompt.copied') : t('postCard.prompt.copyShort')}
            </button>
            <span className="sr-only" role="status" aria-live="polite">
              {copied ? t('postCard.prompt.copied') : ''}
            </span>
          </>
        ) : null}
      </div>
      <p
        ref={textRef}
        tabIndex={expanded ? -1 : undefined}
        dir="ltr"
        className={cn('m-0 font-mono text-code break-words whitespace-pre-wrap', clamped && CLAMP_CLASS[clamp])}
      >
        {clamped ? withoutBlankLines(prompt) : prompt}
      </p>
      {overflowing ? (
        <button
          type="button"
          onClick={expand}
          className="relative z-10 h-8 self-start rounded-pill text-label text-brand-text hit-area"
        >
          {t('postCard.prompt.showFull')}
        </button>
      ) : null}
    </div>
  )
}
