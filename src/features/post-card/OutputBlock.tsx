import { useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { textDirection } from '@shared/rules/direction.ts'
import { useUiDir } from '@/lib/useUiDir'
import { cn } from '@/lib/utils'
import { useOverflow } from './useOverflow'

interface OutputBlockProps {
  /** The raw output; it sets the direction and is shown as it is when there are no children. */
  output: string
  /** The rendered output (M3.3's sanitized Markdown). */
  children?: ReactNode
  /** The feed's preview: 4 lines, with "Show more" only when something is hidden. The post page shows it all. */
  clamp?: boolean
  className?: string
}

/** The output block (NETWORK §4): the prompt block's shape on `--surface`. Wide content scrolls inside. */
export function OutputBlock({ output, children, clamp = false, className }: OutputBlockProps) {
  const { t } = useTranslation()
  const uiDir = useUiDir()
  const [expanded, setExpanded] = useState(false)
  const clamped = clamp && !expanded
  const [bodyRef, overflowing] = useOverflow<HTMLDivElement>(clamped, output)

  // The button removes itself, so the focus goes to what it revealed instead of dropping to <body>.
  function expand() {
    flushSync(() => setExpanded(true))
    bodyRef.current?.focus()
  }
  return (
    <div
      role="group"
      aria-label={t('postCard.output')}
      data-slot="output-block"
      className={cn('flex min-w-0 flex-col rounded-panel bg-surface px-3.5 pb-3 text-ink', className)}
    >
      <div className="flex h-11 items-center">
        <span className="text-small font-semibold text-muted">{t('postCard.output')}</span>
      </div>
      <div
        ref={bodyRef}
        data-slot="output-body"
        tabIndex={expanded ? -1 : undefined}
        dir={textDirection(output, uiDir)}
        // 4 lines of 16/1.5 = 6rem. Not `line-clamp`: the rendered Markdown holds block elements.
        className={cn(
          'text-body break-words',
          clamped ? 'max-h-24 overflow-x-auto overflow-y-hidden' : 'overflow-x-auto',
          children === undefined && 'whitespace-pre-wrap',
        )}
      >
        {children ?? output}
      </div>
      {overflowing ? (
        <button
          type="button"
          onClick={expand}
          className="relative z-10 mt-1 h-8 self-start rounded-pill text-label text-brand-text hit-area"
        >
          {t('postCard.showMore')}
        </button>
      ) : null}
    </div>
  )
}
