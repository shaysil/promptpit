// The code viewer (SPEC §6.5.4): the overlay `?view=code&post=<id>`, so Back closes it (§6.1). A dialog from 640 px,
// full screen on phones. Header: the repo name (LTR), its default branch and stars, Open on GitHub and Close. Body: the
// file tree (a drawer from the inline-start side on phones) and the content pane, which shows the README until a file
// is chosen. GitHub degraded (rate-limited, missing, empty) ends in a clear state with Open on GitHub (Review focus 4).
import { useCallback, useState, type ReactNode } from 'react'
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { BookOpenIcon, GitBranchIcon, PanelLeftIcon, StarIcon, XIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { RepoRef } from '@shared/domain/types.ts'
import type { OverlayState } from '@/app/overlay'
import { useBreakpoint } from '@/app/useBreakpoint'
import { EmptyState } from '@/components/DataStates'
import { GitHubLogo } from '@/components/GitHubLogo'
import { Button } from '@/components/ui/button'
import { Dialog, DialogDescription, DialogOverlay, DialogPortal, DialogTitle } from '@/components/ui/dialog'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { usePost, useRepoInfo } from '@/data'
import { useRepoTree } from '@/data/github-hooks'
import { cn } from '@/lib/utils'
import { FileTree } from './FileTree'
import { FileView } from './FileView'
import { ReadmeView } from './ReadmeView'
import { useProxyStatus } from './viewer-status'
import { OpenOnGitHub, PaneNotice, ProxyProblem } from './ViewerStates'

const POPUP = cn(
  'fixed inset-0 z-50 flex flex-col overflow-hidden bg-panel text-ink outline-none',
  'sm:inset-auto sm:top-1/2 sm:start-1/2 sm:h-[min(860px,calc(100dvh-4rem))] sm:w-[min(1120px,calc(100vw-4rem))]',
  'sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rtl:translate-x-1/2 sm:rounded-card sm:border sm:border-line sm:shadow-dialog',
  'duration-200 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0',
)

export function CodeViewer({ overlay, onClose }: { overlay: OverlayState; onClose(): void }) {
  const { t } = useTranslation()
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogPortal>
        <DialogOverlay />
        <DialogPrimitive.Popup data-slot="code-viewer" className={POPUP}>
          {overlay.postId ? (
            <ViewerForPost key={overlay.postId} postId={overlay.postId} />
          ) : (
            <Shell title={null}>
              <PaneNotice role="alert">{t('code.noRepo')}</PaneNotice>
            </Shell>
          )}
        </DialogPrimitive.Popup>
      </DialogPortal>
    </Dialog>
  )
}

/** The header row and a body; the title is the repo name once known. */
function Shell({
  title,
  meta,
  actions,
  children,
}: {
  title: RepoRef | null
  meta?: ReactNode
  actions?: ReactNode
  children: ReactNode
}) {
  const { t } = useTranslation()
  return (
    <>
      <header className="flex min-w-0 items-center gap-2 border-b border-line px-3 py-2 sm:px-4">
        {actions}
        <div className="flex min-w-0 flex-1 flex-col">
          <DialogTitle className="flex min-w-0 items-center gap-2 pe-0">
            <GitHubLogo className="size-5 shrink-0" />
            {title ? (
              <span dir="ltr" className="min-w-0 truncate">
                {title.name}
              </span>
            ) : (
              <span>{t('repo.viewCode')}</span>
            )}
          </DialogTitle>
          <DialogDescription className="sr-only">{t('code.description')}</DialogDescription>
          {title ? (
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 text-meta text-muted">
              <span dir="ltr" className="min-w-0 truncate font-mono text-code">
                {title.owner}/{title.name}
              </span>
              {meta}
            </div>
          ) : null}
        </div>
        {title ? <OpenOnGitHub href={title.url} iconOnlyOnPhone /> : null}
        <DialogPrimitive.Close render={<Button variant="ghost" size="icon" />}>
          <XIcon aria-hidden />
          <span className="sr-only">{t('common.close')}</span>
        </DialogPrimitive.Close>
      </header>
      <div className="flex min-h-0 flex-1">{children}</div>
    </>
  )
}

function ViewerForPost({ postId }: { postId: string }) {
  const { t } = useTranslation()
  const post = usePost(postId)
  const repo = post.data && 'repo' in post.data ? post.data.repo : undefined

  if (repo) return <RepoViewer repo={repo} />
  if (post.status === 'loading') {
    return (
      <Shell title={null}>
        <ProxyProblem status="loading" label={t('code.loading')} notFound="" href="" onRetry={post.refetch} />
      </Shell>
    )
  }
  if (post.status === 'offline' || post.status === 'error') {
    return (
      <Shell title={null}>
        <div className="flex-1">
          <ProxyProblem status={post.status} label="" notFound="" href="" onRetry={post.refetch} />
        </div>
      </Shell>
    )
  }
  return (
    <Shell title={null}>
      <div className="flex-1">
        <PaneNotice role="alert">{post.error?.code === 'not_found' ? t('post.notFound') : t('code.noRepo')}</PaneNotice>
      </div>
    </Shell>
  )
}

function RepoViewer({ repo }: { repo: RepoRef }) {
  const { t, i18n } = useTranslation()
  const phone = useBreakpoint() === 'phone'
  const info = useRepoInfo(repo.owner, repo.name)
  const infoStatus = useProxyStatus(info)
  const gitRef = info.data?.defaultBranch ?? ''
  const tree = useRepoTree(repo.owner, repo.name, gitRef)
  const treeStatus = useProxyStatus(tree)
  const [selected, setSelected] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set())
  const [drawer, setDrawer] = useState(false)

  const onToggle = useCallback((path: string) => {
    setExpanded((current) => {
      const next = new Set(current)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }, [])
  const onSelect = useCallback((path: string) => {
    setSelected(path)
    setDrawer(false)
  }, [])

  const stars = info.data ? new Intl.NumberFormat(i18n.language).format(info.data.stars) : null
  const meta = info.data ? (
    <>
      <span className="flex items-center gap-1 whitespace-nowrap">
        <GitBranchIcon aria-hidden className="size-3.5" />
        <span className="sr-only">{t('code.branch', { branch: info.data.defaultBranch })}</span>
        <span aria-hidden dir="ltr" className="font-mono text-code">
          {info.data.defaultBranch}
        </span>
      </span>
      <span className="flex items-center gap-1 whitespace-nowrap">
        <StarIcon aria-hidden className="size-3.5" />
        <span aria-hidden>{stars}</span>
        <span className="sr-only">{t('repo.stars', { count: info.data.stars, formatted: stars })}</span>
      </span>
    </>
  ) : infoStatus === 'loading' ? (
    <Skeleton className="h-3.5 w-24" />
  ) : null

  // The repo itself did not answer: nothing below can load.
  if (infoStatus !== 'ready' && infoStatus !== 'loading') {
    return (
      <Shell title={repo} meta={meta}>
        <div className="min-w-0 flex-1 overflow-y-auto">
          <ProxyProblem status={infoStatus} label="" notFound={t('repo.unavailable')} href={repo.url} onRetry={() => void info.refetch()} />
        </div>
      </Shell>
    )
  }

  const empty = tree.data !== undefined && tree.data.entries.length === 0
  const treePane =
    tree.data && !empty ? (
      <FileTree
        owner={repo.owner}
        repo={repo.name}
        tree={tree.data}
        expanded={expanded}
        selected={selected}
        onToggle={onToggle}
        onSelect={onSelect}
        className="px-2"
      />
    ) : treeStatus === 'ready' || treeStatus === 'loading' ? (
      <ProxyProblem status="loading" label={t('code.loading')} notFound="" href={repo.url} onRetry={() => void tree.refetch()} />
    ) : (
      <ProxyProblem status={treeStatus} label="" notFound={t('repo.unavailable')} href={repo.url} onRetry={() => void tree.refetch()} />
    )

  const showFiles =
    phone && !empty ? (
      <Button variant="ghost" size="icon" onClick={() => setDrawer(true)} aria-label={t('code.showFiles')}>
        <PanelLeftIcon aria-hidden className="rtl:-scale-x-100" />
      </Button>
    ) : null

  return (
    <Shell title={repo} meta={meta} actions={showFiles}>
      {empty ? (
        <div className="min-w-0 flex-1 overflow-y-auto">
          <EmptyState title={t('code.empty')} action={<OpenOnGitHub href={repo.url} />} />
        </div>
      ) : (
        <>
          {phone ? (
            <Sheet open={drawer} onOpenChange={setDrawer}>
              <SheetContent side="start" className="gap-0 p-0">
                <SheetHeader className="border-b border-line">
                  <SheetTitle>{t('code.files')}</SheetTitle>
                  <SheetDescription className="sr-only">{t('code.description')}</SheetDescription>
                </SheetHeader>
                <div className="min-h-0 flex-1 overflow-y-auto">{treePane}</div>
              </SheetContent>
            </Sheet>
          ) : (
            <div className="w-72 shrink-0 overflow-y-auto border-e border-line">{treePane}</div>
          )}
          <div data-slot="code-content" className="flex min-w-0 flex-1 flex-col overflow-y-auto">
            {selected ? (
              <>
                <div className="flex min-w-0 items-center gap-2 border-b border-line px-4 py-1">
                  <span dir="ltr" className="min-w-0 flex-1 font-mono text-code break-all">
                    {selected}
                  </span>
                  <Button variant="text" size="sm" onClick={() => setSelected(null)}>
                    <BookOpenIcon aria-hidden />
                    {t('code.readme')}
                  </Button>
                </div>
                <FileView key={selected} owner={repo.owner} repo={repo.name} repoUrl={repo.url} gitRef={gitRef} path={selected} />
              </>
            ) : (
              <ReadmeView owner={repo.owner} repo={repo.name} repoUrl={repo.url} />
            )}
          </div>
        </>
      )}
    </Shell>
  )
}
