import { useEffect, useRef, useState } from 'react'
import { CheckIcon, CopyIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { CHAT_LIMITS } from '@shared/rules/chat.ts'
import { textDirection } from '@shared/rules/direction.ts'
import { toast } from '@/lib/toast'
import { useUiDir } from '@/lib/useUiDir'

/** How long Copy reads "Copied". */
const COPIED_MS = 2000

/**
 * The one code block of a message (RC-spec §4): monospace, `dir="ltr"` and never mirrored (the whole block, its label row
 * included), the label ("Prompt", "TypeScript", free text) and a Copy button, and collapsed after 12 lines with Show
 * more. Copy takes the whole text, collapsed or not. It is plain text: no highlighter is loaded for a chat.
 */
export function CodeBlockView({ code }: { code: { text: string; label?: string } }) {
  const { t } = useTranslation()
  const uiDir = useUiDir()
  const [expanded, setExpanded] = useState(false)
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  const lines = code.text.split('\n')
  const collapsible = lines.length > CHAT_LIMITS.codeCollapseLines
  const shown = collapsible && !expanded ? lines.slice(0, CHAT_LIMITS.codeCollapseLines).join('\n') : code.text
  const label = code.label || t('chat.code.label')

  async function copy() {
    try {
      await navigator.clipboard.writeText(code.text)
    } catch {
      toast.error(t('chat.code.copyFailed'))
      return
    }
    setCopied(true)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setCopied(false), COPIED_MS)
  }

  return (
    <div
      role="group"
      aria-label={label}
      dir="ltr"
      data-slot="code-block"
      className="flex min-w-0 flex-col overflow-hidden rounded-panel border border-line bg-bg text-ink"
    >
      <div className="flex items-center justify-between gap-2 border-b border-line ps-3 pe-1">
        <span dir={textDirection(label, uiDir)} className="min-w-0 truncate text-small font-semibold text-muted">
          {label}
        </span>
        <button
          type="button"
          onClick={() => void copy()}
          className="relative flex h-8 items-center gap-1.5 rounded-pill px-2 text-small font-semibold text-brand-text hit-area hover:bg-brand-soft"
        >
          {copied ? <CheckIcon aria-hidden className="size-4" /> : <CopyIcon aria-hidden className="size-4" />}
          {copied ? t('chat.code.copied') : t('chat.code.copy')}
        </button>
      </div>
      <pre tabIndex={0} dir="ltr" className="m-0 max-w-full overflow-x-auto px-3 py-2.5 text-start font-mono text-code whitespace-pre">
        <code>{shown}</code>
      </pre>
      {collapsible ? (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((on) => !on)}
          className="min-h-11 border-t border-line px-3 text-start text-label text-brand-text hover:bg-brand-soft"
        >
          {expanded ? t('chat.code.showLess') : t('chat.code.showMore')}
        </button>
      ) : null}
    </div>
  )
}
