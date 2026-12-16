import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { flushSync } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { textDirection } from '@shared/rules/direction.ts'
import { useBreakpoint } from '@/app/useBreakpoint'
import { useTheme } from '@/design/theme'
import { shikiLangFor } from '@/features/code/languages'
import { useUiDir } from '@/lib/useUiDir'
import { cn } from '@/lib/utils'

/** Lines of code the feed shows before "Show all code": 12, and 8 on phones (MK-spec §1). */
const CODE_CLAMP_LINES = { wide: 12, phone: 8 } as const

/** The lines a reader counts: a final newline ends the last line, it does not start another (CRLF is one break). */
const linesOf = (code: string) => code.replace(/\r?\n$/, '').split(/\r?\n/)

interface CodeBlockProps {
  code: string
  /** The language as the author wrote it (free text); it names the block and picks the colours. */
  language?: string
  /** `feed` shows the first lines and "Show all code" when there are more; `none` (the post page) shows everything. */
  clamp?: 'feed' | 'none'
  className?: string
}

/**
 * The code of a Code post (MK-spec §1): DM Mono, left to right in both languages and never mirrored, one line per line
 * of code and never wrapped (a long line scrolls sideways inside the block). It shows at once as plain text and gets
 * Shiki's colours when the highlighter (a lazy chunk, loaded only for a language it knows) has them. Shiki escapes the
 * code, so its HTML holds no markup from the post. The `<pre>` takes focus so a keyboard can scroll it (§10.1).
 */
export function CodeBlock({ code, language, clamp = 'none', className }: CodeBlockProps) {
  const { t } = useTranslation()
  const uiDir = useUiDir()
  const { resolved } = useTheme()
  const breakpoint = useBreakpoint()
  const [expanded, setExpanded] = useState(false)
  const bodyRef = useRef<HTMLDivElement>(null)
  const [html, setHtml] = useState<{ code: string; grammar: string; theme: string; html: string } | null>(null)

  const lines = linesOf(code)
  const grammar = shikiLangFor(language)
  const limit = CODE_CLAMP_LINES[breakpoint]
  const cut = clamp === 'feed' && !expanded && lines.length > limit

  useEffect(() => {
    if (!grammar) return
    let live = true
    import('@/features/github/highlight')
      .then(({ highlightCode }) => highlightCode(code, grammar, resolved))
      .then((result) => {
        if (live) setHtml({ code, grammar, theme: resolved, html: result })
      })
      // Without colours the plain lines stay: still readable.
      .catch(() => {})
    return () => {
      live = false
    }
  }, [code, grammar, resolved])

  // The button removes itself, so the focus goes to the code it revealed instead of dropping to <body>.
  function showAll() {
    flushSync(() => setExpanded(true))
    bodyRef.current?.querySelector('pre')?.focus()
  }

  const label = language?.trim() || t('postCard.code.label')
  const colored = html && html.code === code && html.grammar === grammar && html.theme === resolved ? html.html : null
  return (
    <div
      role="group"
      aria-label={label}
      dir="ltr"
      data-slot="code-block"
      data-cut={cut ? '' : undefined}
      style={{ '--code-lines': limit } as CSSProperties}
      data-highlighted={colored ? '' : undefined}
      className={cn('code-block flex min-w-0 flex-col overflow-hidden rounded-panel border border-line bg-panel font-mono text-code text-ink', className)}
    >
      {language?.trim() ? (
        <div className="flex items-center border-b border-line px-4 py-1.5">
          <span dir={textDirection(label, uiDir)} className="min-w-0 truncate font-sans text-small font-semibold text-muted">
            {label}
          </span>
        </div>
      ) : null}
      <div ref={bodyRef} dir="ltr" className="min-w-0">
        {colored ? (
          <div dangerouslySetInnerHTML={{ __html: colored }} />
        ) : (
          // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scrollable block must be reachable by keyboard
          <pre tabIndex={0} className="text-ink">
            <code>{lines.join('\n')}</code>
          </pre>
        )}
      </div>
      {cut ? (
        <button
          type="button"
          onClick={showAll}
          className="min-h-11 border-t border-line px-4 text-start text-label text-brand-text hover:bg-brand-soft"
        >
          {t('postCard.code.showAll')}
        </button>
      ) : null}
    </div>
  )
}
