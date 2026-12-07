import { PlayIcon, StarIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { RepoRef } from '@shared/domain/types.ts'
import { textDirection } from '@shared/rules/direction.ts'
import { GitHubLogo } from '@/components/GitHubLogo'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { longAgo } from '@/lib/time'
import { useUiDir } from '@/lib/useUiDir'
import { cn } from '@/lib/utils'

interface RepoCardProps {
  repo: RepoRef
  /** The preview's state (SPEC §6.5.3); without it the card is ready. */
  status?: 'loading' | 'error' | 'rate-limited'
  onViewCode: () => void
  onOpenLive: () => void
  now?: Date
  className?: string
}

/** The repo card (SPEC §6.5.3): GitHub-logo cover, name, description, meta, View code and Open live app. */
export function RepoCard({ repo, status, onViewCode, onOpenLive, now, className }: RepoCardProps) {
  const { t, i18n } = useTranslation()
  const uiDir = useUiDir()
  const fullName = `${repo.owner}/${repo.name}`
  const snapshot = status ? undefined : repo.snapshot
  const stars = snapshot?.stars ? new Intl.NumberFormat(i18n.language).format(snapshot.stars) : null
  const frame = cn('flex min-w-0 flex-col gap-2.5 rounded-panel bg-surface p-3 text-ink', className)

  if (status === 'loading') {
    return (
      <div role="status" data-slot="repo-card" className={frame}>
        <span className="sr-only">{t('repo.loading')}</span>
        <div className="flex items-center gap-3">
          <Skeleton className="size-12 shrink-0" />
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-4 w-full" />
          </div>
        </div>
        <Skeleton className="h-11 w-full rounded-pill" />
      </div>
    )
  }

  return (
    <div role="group" aria-label={fullName} data-slot="repo-card" className={frame}>
      <div className="flex items-center gap-3">
        <span data-slot="repo-cover" className="grid size-12 shrink-0 place-items-center rounded-panel bg-bg">
          <GitHubLogo className="size-6" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <span dir="ltr" className="max-w-full self-start truncate font-mono text-code font-medium">
            {fullName}
          </span>
          {snapshot?.description ? (
            <p dir={textDirection(snapshot.description, uiDir)} className="text-meta break-words text-muted">
              {snapshot.description}
            </p>
          ) : null}
        </div>
      </div>
      {status ? (
        <>
          <p className="text-meta text-muted">{t(status === 'error' ? 'repo.unavailable' : 'repo.rateLimited')}</p>
          <a href={repo.url} target="_blank" rel="noreferrer" className="flex min-h-11 items-center self-start text-label text-brand-text">
            {t('repo.openOnGitHub')}
          </a>
        </>
      ) : (
        <>
          {snapshot ? (
            <div className="flex flex-wrap items-center gap-x-3 text-meta text-muted">
              {snapshot.language ? (
                <span dir="ltr" className="whitespace-nowrap">
                  {snapshot.language}
                </span>
              ) : null}
              {stars ? (
                <span className="flex items-center gap-1 whitespace-nowrap">
                  <StarIcon aria-hidden className="size-3.5" />
                  <span aria-hidden>{stars}</span>
                  <span className="sr-only">{t('repo.stars', { count: snapshot.stars, formatted: stars })}</span>
                </span>
              ) : null}
              <span className="whitespace-nowrap">{t('repo.updated', { when: longAgo(snapshot.pushedAt, i18n.language, now) })}</span>
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" className="flex-1" onClick={onViewCode}>
              {t('repo.viewCode')}
            </Button>
            {repo.liveUrl ? (
              <Button className="flex-1" onClick={onOpenLive}>
                <PlayIcon aria-hidden className="size-3.5 fill-current" />
                {t('repo.openLive')}
              </Button>
            ) : null}
          </div>
        </>
      )}
    </div>
  )
}
