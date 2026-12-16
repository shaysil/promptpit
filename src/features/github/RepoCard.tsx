import { CodeXmlIcon, PlayIcon, StarIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { RepoRef } from '@shared/domain/types.ts'
import { tintFor } from '@shared/rules/avatar.ts'
import { textDirection } from '@shared/rules/direction.ts'
import { GitHubLogo } from '@/components/GitHubLogo'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { languageColor } from '@/design/languageColors'
import { longAgo } from '@/lib/time'
import { TINT_BG } from '@/lib/tints'
import { useUiDir } from '@/lib/useUiDir'
import { cn } from '@/lib/utils'
import { useLiveRepo, type RepoPreviewNote, type RepoPreviewStatus } from './useLiveRepo'

interface RepoCardProps {
  repo: RepoRef
  /** `live` reads the repo from GitHub (PLAN M6.5) and sets `status` itself; `static` (the default) shows `repo` as it is. */
  mode?: 'static' | 'live'
  /** The post that stores the repo: in live mode its stale snapshot is refreshed. */
  postId?: string
  /** The preview's state (SPEC §6.5.3); without it the card is ready. */
  status?: RepoPreviewStatus
  /** Why a stored snapshot is shown instead of GitHub's answer (live mode). */
  note?: RepoPreviewNote
  onViewCode: () => void
  /** Opens the live site; called with its URL. */
  onOpenLive: (url: string) => void
  /** On a listing's page the market panel owns the one violet button, so Open live app is secondary. */
  liveVariant?: 'primary' | 'secondary'
  /** The profile's Projects card has a 96 px band instead of 112. */
  compact?: boolean
  now?: Date
  className?: string
}

/**
 * The project card (NETWORK §4, SPEC §6.5.3): a band in the repo's tint with the GitHub logo, the short name and
 * `owner/name`; the description (two lines), the meta row (language dot, stars, last update) and View code (secondary)
 * with Open live app (primary, only with a live URL). Projects never look like people: no circle, no initials.
 */
const MESSAGE = {
  error: 'repo.unavailable',
  'rate-limited': 'repo.rateLimited',
  offline: 'states.offline',
  unavailable: 'repo.unavailable',
} as const

export function RepoCard({ mode = 'static', ...props }: RepoCardProps) {
  return mode === 'live' ? <LiveRepoCard {...props} /> : <RepoCardView {...props} />
}

/** The card with GitHub's answer: a skeleton while a repo with no stored snapshot loads, then the data or the error. */
function LiveRepoCard({ repo: stored, postId, ...props }: Omit<RepoCardProps, 'mode'>) {
  const { repo, status, note } = useLiveRepo(stored, postId)
  return <RepoCardView {...props} repo={repo} status={status} note={note} />
}

function RepoCardView({ repo, status, note, onViewCode, onOpenLive, liveVariant = 'primary', compact, now, className }: Omit<RepoCardProps, 'mode' | 'postId'>) {
  const { t, i18n } = useTranslation()
  const uiDir = useUiDir()
  const fullName = `${repo.owner}/${repo.name}`
  const snapshot = status ? undefined : repo.snapshot
  const stars = snapshot?.stars ? new Intl.NumberFormat(i18n.language).format(snapshot.stars) : null
  const frame = cn('flex min-w-0 flex-col overflow-hidden rounded-panel border border-line text-ink', className)

  if (status === 'loading') {
    return (
      <div role="status" data-slot="repo-card" className={frame}>
        <span className="sr-only">{t('repo.loading')}</span>
        <Skeleton className={cn('rounded-none', compact ? 'h-24' : 'h-28')} />
        <div className="flex flex-col gap-2 p-3.5">
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-9 w-40 rounded-pill" />
        </div>
      </div>
    )
  }

  const color = snapshot?.language ? languageColor(snapshot.language) : undefined

  return (
    <div role="group" aria-label={fullName} data-slot="repo-card" className={frame}>
      <div
        data-slot="repo-band"
        className={cn(
          'flex flex-col items-center justify-center gap-1 px-4 text-on-tint',
          compact ? 'h-24' : 'h-28',
          TINT_BG[tintFor(repo.name)],
        )}
      >
        <span dir="ltr" className="flex max-w-full items-center gap-2">
          <GitHubLogo className="size-5" />
          <span className="truncate text-title">{repo.name}</span>
        </span>
        <span dir="ltr" className="max-w-full truncate font-mono text-code">
          {fullName}
        </span>
      </div>
      <div className="flex flex-col gap-1.5 px-3.5 pt-3 pb-1.5">
        {snapshot?.description ? (
          <p dir={textDirection(snapshot.description, uiDir)} className="m-0 line-clamp-2 text-meta break-words">
            {snapshot.description}
          </p>
        ) : null}
        {status ? (
          <>
            <p className="m-0 text-meta text-muted">{t(MESSAGE[status])}</p>
            <a href={repo.url} target="_blank" rel="noreferrer" className="flex min-h-11 items-center self-start text-label text-brand-text">
              {t('repo.openOnGitHub')}
            </a>
          </>
        ) : (
          <>
            {snapshot ? (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-meta text-muted">
                {snapshot.language ? (
                  <span className="flex items-center gap-1.5 whitespace-nowrap">
                    <span
                      aria-hidden
                      data-slot="language-dot"
                      style={color ? { backgroundColor: color } : undefined}
                      className={cn('size-2.5 shrink-0 rounded-pill ring-1 ring-ink/15 ring-inset', !color && 'bg-muted')}
                    />
                    <span dir="ltr">{snapshot.language}</span>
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
            {note ? (
              <p data-slot="repo-note" className="m-0 text-meta text-muted">
                {t(MESSAGE[note])}
              </p>
            ) : null}
            <div className="flex flex-wrap gap-x-2 gap-y-1">
              <Button size="sm" variant="secondary" onClick={onViewCode}>
                <CodeXmlIcon aria-hidden className="size-4" />
                {t('repo.viewCode')}
              </Button>
              {repo.liveUrl ? (
                <Button size="sm" variant={liveVariant} onClick={() => onOpenLive(repo.liveUrl!)}>
                  <PlayIcon aria-hidden className="size-3 fill-current" />
                  {t('repo.openLive')}
                </Button>
              ) : null}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
