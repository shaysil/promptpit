import { useEffect, useRef, useState } from 'react'
import { CheckIcon, CopyIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { textDirection } from '@shared/rules/direction.ts'
import { useUiDir } from '@/lib/useUiDir'
import { cn } from '@/lib/utils'

/** How long the Copy button reads "Copied" (SPEC §6.4.3, §7.5). */
export const COPIED_MS = 2000

const CLAMP_CLASS = { 3: 'line-clamp-3', 5: 'line-clamp-5', none: '' } as const

interface PromptBlockProps {
  prompt: string
  model?: string
  /** Lines shown in a preview (3 or 5); `none` (the post page) shows the whole prompt. */
  clamp?: keyof typeof CLAMP_CLASS
  className?: string
}

/** A clamped preview drops blank lines, so it never ends on a lone ellipsis. */
const withoutBlankLines = (text: string) => text.split('\n').filter((line) => line.trim()).join('\n')

/**
 * The prompt block (SPEC §6.4.3, CLEAN-PASS §2): `--brand-soft` with a `--brand-line` border, a 44 px header (label,
 * model, Copy) and the prompt in DM Mono, always LTR. Copy takes the whole prompt, reads "Copied" for 2 s (announced
 * politely) and toasts when the clipboard refuses or does not exist. The button sits above a card's stretched link.
 */
export function PromptBlock({ prompt, model, clamp = 'none', className }: PromptBlockProps) {
  const { t } = useTranslation()
  const uiDir = useUiDir()
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      clearTimeout(timer.current)
    }
  }, [])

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
      return // Nothing was copied, so the button must not claim it was.
    }
    setCopied(true)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setCopied(false), COPIED_MS)
  }

  const Icon = copied ? CheckIcon : CopyIcon

  return (
    <div
      role="group"
      aria-label={t('postCard.prompt.label')}
      data-slot="prompt-block"
      className={cn('min-w-0 rounded-panel border border-brand-line bg-brand-soft px-3.5 pb-3 text-ink', className)}
    >
      <div className="flex h-11 items-center gap-2">
        <span className="shrink-0 text-small font-semibold text-brand-text">{t('postCard.prompt.label')}</span>
        {model ? (
          <span dir={textDirection(model, uiDir)} className="min-w-0 truncate text-small text-muted">
            {model}
          </span>
        ) : null}
        <button
          type="button"
          onClick={() => void copy()}
          aria-label={copied ? t('postCard.prompt.copied') : t('postCard.prompt.copy')}
          className="relative z-10 ms-auto -me-2 flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-pill px-2 text-label text-brand-text"
        >
          <Icon className="size-4" aria-hidden />
          {copied ? t('postCard.prompt.copied') : t('postCard.prompt.copyShort')}
        </button>
        <span className="sr-only" role="status" aria-live="polite">
          {copied ? t('postCard.prompt.copied') : ''}
        </span>
      </div>
      <p dir="ltr" className={cn('m-0 font-mono text-code break-words whitespace-pre-wrap', CLAMP_CLASS[clamp])}>
        {clamp === 'none' ? prompt : withoutBlankLines(prompt)}
      </p>
    </div>
  )
}
