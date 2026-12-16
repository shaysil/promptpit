// One file in the code viewer (SPEC §6.5.4): source with Shiki colours and line numbers, Markdown rendered (with a View
// source toggle), images inline from their raw URL, and binary or over-1 MB files as "Too large to preview here" with
// Open on GitHub. Code and paths are LTR and never mirrored.
import { useEffect, useState, type CSSProperties } from 'react'
import { CodeIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useRepoFile } from '@/data/github-hooks'
import { useTheme } from '@/design/theme'
import OutputMarkdown from '@/features/post-card/OutputMarkdown'
import { cn } from '@/lib/utils'
import { useProxyStatus } from './viewer-status'
import { PaneNotice, ProxyProblem } from './ViewerStates'

const isMarkdown = (path: string) => /\.(md|markdown)$/i.test(path)

/** The address of a file on github.com. */
function blobUrl(repoUrl: string, gitRef: string, path: string): string {
  const encode = (value: string) => value.split('/').map(encodeURIComponent).join('/')
  return `${repoUrl}/blob/${encode(gitRef)}/${encode(path)}`
}

interface FileViewProps {
  owner: string
  repo: string
  repoUrl: string
  gitRef: string
  path: string
}

export function FileView({ owner, repo, repoUrl, gitRef, path }: FileViewProps) {
  const { t } = useTranslation()
  const query = useRepoFile(owner, repo, gitRef, path)
  const status = useProxyStatus(query)
  const [source, setSource] = useState(false)
  const href = blobUrl(repoUrl, gitRef, path)
  const file = query.data

  if (status !== 'ready' || !file) {
    return (
      <ProxyProblem
        status={status === 'ready' ? 'loading' : status}
        label={t('code.loadingFile')}
        notFound={t('code.fileMissing')}
        href={href}
        onRetry={() => void query.refetch()}
      />
    )
  }

  if (file.kind === 'image') {
    return (
      // A repo image has no known size: it sits in a fixed 16:9 box, so the pane does not jump when it arrives (SPEC §10.2).
      <div className="flex justify-center p-4">
        <div className="flex aspect-video w-full max-w-full items-center justify-center">
          {/* Centred at its own size, never enlarged; a large one is scaled down to fit. */}
          <img src={file.rawUrl} alt={path} loading="lazy" decoding="async" className="max-h-full max-w-full object-contain" />
        </div>
      </div>
    )
  }
  if (file.kind !== 'text' || file.content === undefined) {
    return <PaneNotice href={href}>{t('code.tooLarge')}</PaneNotice>
  }

  const content = file.content
  if (isMarkdown(path)) {
    return (
      <div className="flex flex-col gap-3 p-4">
        <button
          type="button"
          aria-pressed={source}
          onClick={() => setSource((on) => !on)}
          className={cn(
            'flex min-h-11 items-center gap-2 self-end rounded-pill px-3 text-label text-brand-text hover:bg-brand-soft',
            source && 'bg-brand-soft',
          )}
        >
          <CodeIcon aria-hidden className="size-4" />
          {t('code.viewSource')}
        </button>
        {source ? <CodeBlock code={content} path={path} /> : <OutputMarkdown markdown={content} />}
      </div>
    )
  }
  return (
    <div className="p-4">
      <CodeBlock code={content} path={path} />
    </div>
  )
}

/**
 * The code, numbered: plain at once, then Shiki's colours when the highlighter (loaded with this view, not before) has
 * them. Shiki escapes the code, so its HTML carries no markup from the file. The block is a region named by the path,
 * and its `<pre>` takes focus so a keyboard can scroll it sideways (§10.1).
 */
function CodeBlock({ code, path }: { code: string; path: string }) {
  const { resolved } = useTheme()
  const [html, setHtml] = useState<{ code: string; path: string; theme: string; html: string } | null>(null)

  useEffect(() => {
    let live = true
    import('./highlight')
      .then(({ highlight }) => highlight(code, path, resolved))
      .then((result) => {
        if (live) setHtml({ code, path, theme: resolved, html: result })
      })
      // Without colours the plain lines stay: still readable.
      .catch(() => {})
    return () => {
      live = false
    }
  }, [code, path, resolved])

  const lines = code.replace(/\r?\n$/, '').split(/\r?\n/)
  // The gutter fits the longest line number.
  const gutter = { '--gutter': `${String(lines.length).length}ch` } as CSSProperties
  const frame = 'code-lines overflow-hidden rounded-panel border border-line font-mono text-code'

  if (html && html.code === code && html.path === path && html.theme === resolved) {
    return <div role="region" aria-label={path} dir="ltr" data-slot="code" data-highlighted="" style={gutter} className={frame} dangerouslySetInnerHTML={{ __html: html.html }} />
  }
  return (
    <div role="region" aria-label={path} dir="ltr" data-slot="code" style={gutter} className={frame}>
      {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scrollable block must be reachable by keyboard */}
      <pre tabIndex={0} className="bg-panel text-ink">
        <code>
          {lines.map((line, i) => (
            <span key={i} className="line">
              {line}
              {i < lines.length - 1 ? '\n' : null}
            </span>
          ))}
        </code>
      </pre>
    </div>
  )
}
