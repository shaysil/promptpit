// The live-app viewer (SPEC §6.5.5): the overlay `?view=live&post=<id>`, so Back closes it (§6.1). A dialog from 640 px,
// full screen on phones. The embed check runs first: an embeddable site opens in a sandboxed iframe; one that forbids
// framing (or that the server refuses, `blocked_url`) gets the message and Open in new tab. Toolbar: the URL (LTR),
// Reload, Open in new tab, Full screen and Close. Full screen is a viewport mode first (iPhone Safari has no Fullscreen
// API for iframes) and also asks the browser for the Fullscreen API where it exists.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { ExternalLinkIcon, MaximizeIcon, MinimizeIcon, RotateCwIcon, XIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { RepoRef } from '@shared/domain/types.ts'
import type { OverlayState } from '@/app/overlay'
import { Button, buttonVariants } from '@/components/ui/button'
import { Dialog, DialogDescription, DialogOverlay, DialogPortal, DialogTitle } from '@/components/ui/dialog'
import { usePost, useEmbedCheck } from '@/data'
import { cn } from '@/lib/utils'
import { useLiveRepo } from './useLiveRepo'
import { useProxyStatus } from './viewer-status'
import { PaneNotice, ProxyProblem } from './ViewerStates'

const SANDBOX = 'allow-scripts allow-same-origin allow-forms allow-popups allow-modals'

const POPUP = 'fixed z-50 flex flex-col overflow-hidden bg-panel text-ink outline-none duration-200 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0'
/** From 640 px a dialog; below, the whole screen. */
const WINDOWED = cn(
  'inset-0',
  'sm:inset-auto sm:top-1/2 sm:start-1/2 sm:h-[min(860px,calc(100dvh-4rem))] sm:w-[min(1120px,calc(100vw-4rem))]',
  'sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rtl:translate-x-1/2 sm:rounded-card sm:border sm:border-line sm:shadow-dialog',
)
/** Full screen mode: covers the viewport at every width. */
const FULL = 'inset-0'

export function LiveViewer({ overlay, onClose }: { overlay: OverlayState; onClose(): void }) {
  const popup = useRef<HTMLDivElement>(null)
  const [full, setFull] = useState(false)
  // Whether the browser itself went full screen for us, so its own exit (Esc) can leave the viewport mode too.
  const native = useRef(false)

  useEffect(() => {
    const onChange = () => {
      if (native.current && !document.fullscreenElement) {
        native.current = false
        setFull(false)
      }
    }
    document.addEventListener('fullscreenchange', onChange)
    return () => {
      document.removeEventListener('fullscreenchange', onChange)
      if (native.current && document.fullscreenElement) void document.exitFullscreen?.()?.catch(() => {})
    }
  }, [])

  const toggleFull = useCallback(() => {
    const next = !full
    setFull(next)
    if (next) {
      // The viewport mode is the baseline: a refusal, or no API at all, leaves it as it is.
      const request = popup.current?.requestFullscreen?.()
      if (request) {
        native.current = true
        void Promise.resolve(request).catch(() => {
          native.current = false
        })
      }
    } else if (native.current) {
      native.current = false
      if (document.fullscreenElement) void document.exitFullscreen?.()?.catch(() => {})
    }
  }, [full])

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogPortal>
        <DialogOverlay />
        <DialogPrimitive.Popup
          ref={popup}
          data-slot="live-viewer"
          data-mode={full ? 'full' : 'window'}
          className={cn(POPUP, full ? FULL : WINDOWED)}
        >
          {overlay.postId ? <ViewerForPost key={overlay.postId} postId={overlay.postId} full={full} onToggleFull={toggleFull} /> : <NoApp />}
        </DialogPrimitive.Popup>
      </DialogPortal>
    </Dialog>
  )
}

function NoApp() {
  const { t } = useTranslation()
  return (
    <Shell title={null}>
      <PaneNotice role="alert">{t('live.noLive')}</PaneNotice>
    </Shell>
  )
}

interface ShellProps {
  title: RepoRef | null
  url?: string
  /** Reload and Full screen belong to a shown app. */
  frame?: { onReload(): void; full: boolean; onToggleFull(): void }
  /** The Open in new tab link in the toolbar; the body carries its own when it says the site cannot be previewed. */
  newTab?: boolean
  children: ReactNode
}

/** The toolbar and a body. The title is the repo name once known. */
function Shell({ title, url, frame, newTab = false, children }: ShellProps) {
  const { t } = useTranslation()
  return (
    <>
      <header className="flex min-w-0 items-center gap-1 border-b border-line px-3 py-2 sm:gap-2 sm:px-4">
        <div className="flex min-w-0 flex-1 flex-col">
          <DialogTitle className="flex min-w-0 items-center pe-0">
            {title ? (
              <span dir="ltr" className="min-w-0 truncate">
                {title.name}
              </span>
            ) : (
              <span>{t('live.title')}</span>
            )}
          </DialogTitle>
          <DialogDescription className="sr-only">{t('live.description')}</DialogDescription>
          {url ? (
            <span data-slot="live-url" dir="ltr" className="min-w-0 truncate text-meta text-muted">
              {url}
            </span>
          ) : null}
        </div>
        {frame ? (
          <Button variant="ghost" size="icon" onClick={frame.onReload}>
            <RotateCwIcon aria-hidden />
            <span className="sr-only">{t('live.reload')}</span>
          </Button>
        ) : null}
        {url && newTab ? <OpenInNewTab href={url} iconOnlyOnPhone /> : null}
        {frame ? (
          <Button variant="ghost" size="icon" onClick={frame.onToggleFull} aria-pressed={frame.full}>
            {frame.full ? <MinimizeIcon aria-hidden /> : <MaximizeIcon aria-hidden />}
            <span className="sr-only">{frame.full ? t('live.exitFullScreen') : t('live.fullScreen')}</span>
          </Button>
        ) : null}
        <DialogPrimitive.Close render={<Button variant="ghost" size="icon" />}>
          <XIcon aria-hidden />
          <span className="sr-only">{t('common.close')}</span>
        </DialogPrimitive.Close>
      </header>
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </>
  )
}

/** Open in new tab: a link, so it works with no script and the site gets no reference to the app. */
function OpenInNewTab({ href, iconOnlyOnPhone = false, primary = false }: { href: string; iconOnlyOnPhone?: boolean; primary?: boolean }) {
  const { t } = useTranslation()
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={iconOnlyOnPhone ? t('live.openInNewTab') : undefined}
      className={cn(buttonVariants({ variant: primary ? 'primary' : 'secondary', size: 'sm' }), iconOnlyOnPhone && 'max-sm:w-[34px] max-sm:px-0')}
    >
      <ExternalLinkIcon aria-hidden />
      <span className={cn(iconOnlyOnPhone && 'max-sm:sr-only')}>{t('live.openInNewTab')}</span>
    </a>
  )
}

function ViewerForPost({ postId, full, onToggleFull }: { postId: string; full: boolean; onToggleFull(): void }) {
  const { t } = useTranslation()
  const post = usePost(postId)
  const repo = post.data && 'repo' in post.data ? post.data.repo : undefined

  if (repo) return <RepoViewer repo={repo} full={full} onToggleFull={onToggleFull} />
  if (post.status === 'loading') {
    return (
      <Shell title={null}>
        <ProxyProblem status="loading" label={t('live.loading')} notFound="" href="" onRetry={post.refetch} />
      </Shell>
    )
  }
  if (post.status === 'offline' || post.status === 'error') {
    return (
      <Shell title={null}>
        <ProxyProblem status={post.status} label="" notFound="" href="" onRetry={post.refetch} />
      </Shell>
    )
  }
  return (
    <Shell title={null}>
      <PaneNotice role="alert">{post.error?.code === 'not_found' ? t('post.notFound') : t('live.noLive')}</PaneNotice>
    </Shell>
  )
}

/** The repo's live site as the card shows it (GitHub's answer when there is one, else the stored one). */
function RepoViewer({ repo: stored, full, onToggleFull }: { repo: RepoRef; full: boolean; onToggleFull(): void }) {
  const { t } = useTranslation()
  const { repo } = useLiveRepo(stored)
  const url = repo.liveUrl
  const check = useEmbedCheck(url)
  const status = useProxyStatus(check)
  // Reload remounts the frame; a new key is a new document.
  const [generation, setGeneration] = useState(0)
  const reload = useCallback(() => setGeneration((n) => n + 1), [])

  if (!url) {
    return (
      <Shell title={repo}>
        <PaneNotice role="alert">{t('live.noLive')}</PaneNotice>
      </Shell>
    )
  }

  // The server refuses some addresses (400 `blocked_url`): not an error, the site just cannot be previewed here.
  const refused = check.error?.code === 'blocked_url'
  const blocked = refused || (status === 'ready' && check.data?.embeddable === false)
  if (blocked) {
    const unreachable = !refused && check.data?.reason === 'unreachable'
    return (
      <Shell title={repo} url={url}>
        <div data-slot="live-blocked" className="flex flex-col items-center gap-3 px-4 py-12 text-center">
          <p role="status" className="m-0 max-w-[340px] text-body text-muted">
            {unreachable ? t('live.unreachable') : t('live.blocked')}
          </p>
          <OpenInNewTab href={url} primary />
        </div>
      </Shell>
    )
  }

  if (status === 'ready') {
    return (
      <Shell title={repo} url={url} newTab frame={{ onReload: reload, full, onToggleFull }}>
        <iframe
          key={generation}
          src={url}
          title={t('live.frameTitle', { name: repo.name })}
          sandbox={SANDBOX}
          referrerPolicy="strict-origin-when-cross-origin"
          loading="lazy"
          className="min-h-0 w-full flex-1 border-0 bg-panel"
        />
      </Shell>
    )
  }

  // Checking, offline, or a check that failed: the toolbar keeps Open in new tab, which needs no answer from us.
  // (A rate limit or a 404 of the check is no different for the reader: it did not answer, so Retry.)
  const problem = status === 'rate-limited' || status === 'not-found' ? 'error' : status
  return (
    <Shell title={repo} url={url} newTab>
      <ProxyProblem status={problem} label={t('live.checking')} notFound="" href={url} onRetry={() => void check.refetch()} />
    </Shell>
  )
}
