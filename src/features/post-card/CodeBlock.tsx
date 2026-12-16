import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { flushSync } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { textDirection } from '@shared/rules/direction.ts'
import { useBreakpoint } from '@/app/useBreakpoint'
import { useTheme } from '@/design/theme'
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
  const rootRef = useRef<HTMLDivElement>(null)
  // The colours are fetched only for a block within 200 px of the screen: a feed of code posts loads none far below it.
  const [near, setNear] = useState(typeof IntersectionObserver === 'undefined')
  const [html, setHtml] = useState<{ code: string; language: string | undefined; theme: string; first: number | null; html: string } | null>(null)

  const lines = linesOf(code)
  const limit = CODE_CLAMP_LINES[breakpoint]
  const cut = clamp === 'feed' && !expanded && lines.length > limit
  // A clamped card shows `limit` lines, so only those are coloured; "Show all code" colours the rest.
  const first = cut ? limit : null

  useEffect(() => {
    const el = rootRef.current
    if (near || !el) return
    const observer = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setNear(true), {
      rootMargin: '200px',
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [near])

  useEffect(() => {
    if (!near) return
    let live = true
    import('@/features/code/highlight-post')
      .then(({ highlightPostCode }) => highlightPostCode(code, language, resolved, first ?? undefined))
      .then((result) => {
        if (live && result !== null) setHtml({ code, language, theme: resolved, first, html: result })
      })
      // Without colours the plain lines stay: still readable.
      .catch(() => {})
    return () => {
      live = false
    }
  }, [near, code, language, resolved, first])

  // The button removes itself, so the focus goes to the code it revealed instead of dropping to <body>.
  function showAll() {
    flushSync(() => setExpanded(true))
    bodyRef.current?.querySelector('pre')?.focus()
  }

  const name = language?.trim()
  const label = name || t('postCard.code.label')
  const colored = html && html.code === code && html.language === language && html.theme === resolved && html.first === first ? html.html : null
  return (
    <div
      role="group"
      ref={rootRef}
      aria-label={name ? t('postCard.code.groupLabel', { language: name }) : label}
      dir="ltr"
      data-slot="code-block"
      data-cut={cut ? '' : undefined}
      style={{ '--code-lines': limit } as CSSProperties}
      data-highlighted={colored ? '' : undefined}
      className={cn('code-block flex min-w-0 flex-col overflow-hidden rounded-panel border border-line bg-panel font-mono text-code text-ink', className)}
    >
      {name ? (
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
