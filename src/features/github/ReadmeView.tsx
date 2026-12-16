// The README in the code viewer (SPEC §6.5.4): GitHub's rendered HTML, sanitized on the server and again here with
// DOMPurify. Links open in a new tab (`noopener noreferrer`); an in-page `#x` link goes to the README's own
// `user-content-x` heading (GitHub's prefix, kept by the server) and scrolls there without a history entry.
import { useMemo, type MouseEvent } from 'react'
import DOMPurify from 'dompurify'
import { useTranslation } from 'react-i18next'
import { textDirection } from '@shared/rules/direction.ts'
import { useReadme } from '@/data/github-hooks'
import { useUiDir } from '@/lib/useUiDir'
import { useProxyStatus } from './viewer-status'
import { PaneNotice, ProxyProblem } from './ViewerStates'

const PREFIX = 'user-content-'

let purifier: ReturnType<typeof DOMPurify> | null = null

/** One DOMPurify instance for READMEs, so its link hook never touches another caller's sanitizing. */
function readmePurifier(): ReturnType<typeof DOMPurify> {
  if (purifier) return purifier
  const instance = DOMPurify(window)
  instance.addHook('afterSanitizeAttributes', (node) => {
    // README images load late; their size is the author's own `width` / `height` where the HTML has them (SPEC §10.2).
    if (node.tagName === 'IMG') {
      node.setAttribute('loading', 'lazy')
      node.setAttribute('decoding', 'async')
      return
    }
    if (node.tagName !== 'A') return
    const href = node.getAttribute('href')
    if (href === null) return
    if (href.startsWith('#')) {
      const id = href.slice(1)
      if (id && !id.startsWith(PREFIX)) node.setAttribute('href', `#${PREFIX}${id}`)
      node.removeAttribute('target')
      return
    }
    node.setAttribute('target', '_blank')
    node.setAttribute('rel', 'noopener noreferrer')
  })
  purifier = instance
  return instance
}

/** The README's HTML, sanitized for the page, with its links rewritten. */
function sanitizeReadme(html: string): string {
  return readmePurifier().sanitize(html, {
    ADD_ATTR: ['target'],
    // No styling or forms from a README: it could restyle or overlay the app.
    FORBID_TAGS: ['style', 'form', 'input', 'button', 'textarea', 'select'],
    FORBID_ATTR: ['style'],
  })
}

/** An in-page link scrolls inside the README instead of changing the address (Back closes the viewer). */
function onHashLink(event: MouseEvent<HTMLDivElement>) {
  const link = (event.target as Element).closest('a')
  const href = link?.getAttribute('href')
  if (!link || !href?.startsWith('#')) return
  event.preventDefault()
  let id = href.slice(1)
  try {
    id = decodeURIComponent(id)
  } catch {
    // A malformed escape: look the id up as written.
  }
  const target = Array.from(event.currentTarget.querySelectorAll('[id]')).find((el) => el.id === id)
  target?.scrollIntoView({ block: 'start' })
}

export function ReadmeView({ owner, repo, repoUrl }: { owner: string; repo: string; repoUrl: string }) {
  const { t } = useTranslation()
  const uiDir = useUiDir()
  const query = useReadme(owner, repo)
  const status = useProxyStatus(query)
  const html = query.data?.html
  const clean = useMemo(() => (html ? sanitizeReadme(html) : null), [html])
  const dir = useMemo(() => {
    if (!clean) return uiDir
    const doc = new DOMParser().parseFromString(clean, 'text/html')
    return textDirection(doc.body.textContent ?? '', uiDir)
  }, [clean, uiDir])

  if (status !== 'ready') {
    return (
      <ProxyProblem
        status={status}
        label={t('code.loading')}
        notFound={t('repo.unavailable')}
        href={repoUrl}
        onRetry={() => void query.refetch()}
      />
    )
  }
  if (!clean) return <PaneNotice>{t('code.noReadme')}</PaneNotice>
  return (
    // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- the clicks are on the links inside, which are keyboard-reachable
    <div
      dir={dir}
      data-slot="readme"
      onClick={onHashLink}
      className="readme-html min-w-0 p-4 break-words sm:p-6"
      dangerouslySetInnerHTML={{ __html: clean }}
    />
  )
}
