import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { CheckIcon, CopyIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'

/** How long the Copy prompt pill reads "Copied" (SPEC §6.4.3, §7.5). */
export const COPIED_MS = 2000

interface PromptBubbleProps {
  prompt: string
  /**
   * Lines shown before "Show full prompt" (SPEC §6.4.3). Without it the bubble clamps to 5 lines in a narrow
   * container (phones) and 8 in a wide one (desktop).
   */
  clampLines?: number
  className?: string
}

/**
 * The prompt as a violet chat bubble (SPEC §6.4.3, §7.3, §7.4; static reference in the dev gallery).
 *
 * - The text sits on an inner panel (`--bg` with `--ink` text, 12 px radius; in dark it is the dark card colour, not a
 *   white box) inside the violet frame. The text is DM Mono and always `dir="ltr"`. The bubble itself follows the page direction, so its indent and its
 *   6 px tail corner (block-end / inline-end) mirror in Hebrew.
 * - Indent 28 px from the inline-start edge, 56 px once the nearest `@container` ancestor (the post card) is at
 *   least 33.75rem wide (`@post:`, src/index.css). With no container ancestor it keeps the phone layout.
 * - The Copy prompt pill reads "Copied" for 2 s; the status is announced through a polite live region. When the
 *   clipboard refuses (or does not exist), an error toast says so and the pill stays "Copy prompt".
 * - "Show full prompt" appears only when the text really is clipped, and removes the clamp.
 */
export function PromptBubble({ prompt, clampLines, className }: PromptBubbleProps) {
  const { t } = useTranslation()
  const [copied, setCopied] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [clipped, setClipped] = useState(false)
  const textRef = useRef<HTMLParagraphElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      clearTimeout(timer.current)
    }
  }, [])

  useLayoutEffect(() => {
    const el = textRef.current
    if (!el || expanded) return
    const measure = () => setClipped(el.scrollHeight > el.clientHeight + 1)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [prompt, clampLines, expanded])

  async function copy() {
    let ok = true
    try {
      await navigator.clipboard.writeText(prompt)
    } catch {
      ok = false // Also when `navigator.clipboard` is missing (an insecure context).
    }
    if (!mounted.current) return // The write finished after the post left the screen.
    if (!ok) {
      toast.error(t('postCard.prompt.copyFailed'))
      return // Nothing was copied, so the pill must not claim it was.
    }
    setCopied(true)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setCopied(false), COPIED_MS)
  }

  const showToggle = clipped && !expanded
  const clampStyle = clampLines === undefined ? undefined : ({ '--prompt-clamp': clampLines } as CSSProperties)

  return (
    <div
      role="group"
      aria-label={t('postCard.prompt.label')}
      data-slot="prompt-bubble"
      className={cn(
        'ms-7 flex flex-col rounded-bubble rounded-ee-tail bg-brand ps-3.5 pe-1.5 text-brand-foreground @post:ms-14 @post:ps-4 @post:pe-2',
        className,
      )}
    >
      <div className="flex h-11 items-center justify-between gap-2">
        <span className="text-meta font-semibold">{t('postCard.prompt.label')}</span>
        <button type="button" onClick={() => void copy()} className="flex h-11 items-center">
          <span
            data-slot="copy-pill"
            className="flex h-[30px] items-center gap-1.5 rounded-pill bg-brand-foreground px-3 text-meta font-semibold text-on-tint"
          >
            {copied ? <CheckIcon className="size-3.5" aria-hidden /> : <CopyIcon className="size-3.5" aria-hidden />}
            {copied ? t('postCard.prompt.copied') : t('postCard.prompt.copy')}
          </span>
        </button>
        <span className="sr-only" role="status" aria-live="polite">
          {copied ? t('postCard.prompt.copied') : ''}
        </span>
      </div>
      <div
        data-slot="prompt-panel"
        className={cn('mt-2 me-2 rounded-panel bg-bg px-3 py-2.5 text-ink', !showToggle && 'mb-3.5')}
      >
        <p
          ref={textRef}
          dir="ltr"
          style={clampStyle}
          className={cn(
            'm-0 font-mono text-code break-words whitespace-pre-wrap',
            expanded
              ? 'line-clamp-none'
              : cn('line-clamp-(--prompt-clamp)', clampLines === undefined && '[--prompt-clamp:5] @post:[--prompt-clamp:8]'),
          )}
        >
          {prompt}
        </p>
      </div>
      {showToggle ? (
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="flex h-11 items-center self-start text-small font-medium underline underline-offset-3"
        >
          {t('postCard.prompt.showFull')}
        </button>
      ) : null}
    </div>
  )
}
