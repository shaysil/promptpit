// The code viewer's loading and problem states (SPEC §6.5.4; Review focus 4): a GitHub read that is offline, rate-limited,
// missing or failed ends in a clear message, never an endless spinner. No Pit: the viewer is a dialog (MASCOT.md).
import type { ReactNode } from 'react'
import { ExternalLinkIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { ErrorState, OfflineState } from '@/components/DataStates'
import { buttonVariants } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import type { ProxyStatus } from './viewer-status'

/** Open on GitHub: a neutral button-styled link to the same place on github.com, in a new tab. */
export function OpenOnGitHub({ href, iconOnlyOnPhone = false, className }: { href: string; iconOnlyOnPhone?: boolean; className?: string }) {
  const { t } = useTranslation()
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={iconOnlyOnPhone ? t('repo.openOnGitHub') : undefined}
      className={cn(buttonVariants({ variant: 'secondary', size: 'sm' }), iconOnlyOnPhone && 'max-sm:w-[34px] max-sm:px-0', className)}
    >
      <ExternalLinkIcon aria-hidden className="rtl:-scale-x-100" />
      <span className={cn(iconOnlyOnPhone && 'max-sm:sr-only')}>{t('repo.openOnGitHub')}</span>
    </a>
  )
}

/** A message in the content pane, with Open on GitHub under it. */
export function PaneNotice({ children, href, role }: { children: ReactNode; href?: string; role?: 'alert' | 'status' }) {
  return (
    <div className="flex flex-col items-center gap-3 px-4 py-12 text-center">
      <p role={role} className="m-0 max-w-[340px] text-body text-muted">
        {children}
      </p>
      {href ? <OpenOnGitHub href={href} /> : null}
    </div>
  )
}

/** The pane for a read that has not answered: loading lines, or the problem with its way out. */
export function ProxyProblem({
  status,
  label,
  notFound,
  href,
  onRetry,
}: {
  status: Exclude<ProxyStatus, 'ready'>
  /** What is loading, for screen readers. */
  label: string
  /** The message for a 404. */
  notFound: string
  href: string
  onRetry: () => void
}) {
  const { t } = useTranslation()
  switch (status) {
    case 'loading':
      return (
        <div role="status" aria-label={label} className="flex flex-col gap-3 p-4">
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-5/6" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      )
    case 'offline':
      return <OfflineState />
    case 'rate-limited':
      return (
        <PaneNotice role="alert" href={href}>
          {t('repo.rateLimited')}
        </PaneNotice>
      )
    case 'not-found':
      return (
        <PaneNotice role="alert" href={href}>
          {notFound}
        </PaneNotice>
      )
    case 'error':
      return <ErrorState onRetry={onRetry} />
  }
}
