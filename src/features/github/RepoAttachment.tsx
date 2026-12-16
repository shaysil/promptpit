import { PlayIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { RepoRef } from '@shared/domain/types.ts'
import { textDirection } from '@shared/rules/direction.ts'
import { GitHubLogo } from '@/components/GitHubLogo'
import { Button, buttonVariants } from '@/components/ui/button'
import { useUiDir } from '@/lib/useUiDir'
import { cn } from '@/lib/utils'
import { useLiveRepo } from './useLiveRepo'

interface RepoAttachmentProps {
  repo: RepoRef
  /** `live` takes the live site from GitHub and refreshes the post's stale snapshot (PLAN M6.5); it shows no loading state. */
  mode?: 'static' | 'live'
  postId?: string
  onViewCode: () => void
  /** Opens the live site; called with its URL. */
  onOpenLive: (url: string) => void
  /** On a listing's page the market panel owns the one violet button, so Open app is secondary. */
  liveVariant?: 'primary' | 'secondary'
  /** A listing of a template repository: Use this template, a secondary link to GitHub's generate page. */
  template?: { href: string; onUse?: () => void }
  className?: string
}

/**
 * A repo attached to a prompt post (NETWORK §4): one line with the GitHub logo on a 40 px square, `owner/name` and the
 * description (the part that opens the code viewer), then one pill: a primary Open app with a live URL, else a
 * secondary View code.
 */
export function RepoAttachment({ mode = 'static', ...props }: RepoAttachmentProps) {
  return mode === 'live' ? <LiveRepoAttachment {...props} /> : <RepoAttachmentView {...props} />
}

/** The stored repo until GitHub answers, and also when it fails: the one-line attachment has no error state. */
function LiveRepoAttachment({ repo: stored, postId, ...props }: Omit<RepoAttachmentProps, 'mode'>) {
  const { repo, status } = useLiveRepo(stored, postId)
  return <RepoAttachmentView {...props} repo={status ? stored : repo} />
}

function RepoAttachmentView({ repo, onViewCode, onOpenLive, liveVariant = 'primary', template, className }: Omit<RepoAttachmentProps, 'mode' | 'postId'>) {
  const { t } = useTranslation()
  const uiDir = useUiDir()
  const fullName = `${repo.owner}/${repo.name}`
  const description = repo.snapshot?.description
  return (
    <div
      role="group"
      aria-label={fullName}
      data-slot="repo-attachment"
      className={cn('flex min-w-0 items-center gap-3 rounded-panel border border-line py-2 ps-3 pe-2 text-ink', className)}
    >
      <button type="button" onClick={onViewCode} className="flex min-h-11 min-w-0 flex-1 items-center gap-3 text-start">
        <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-panel bg-surface">
          <GitHubLogo className="size-5" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span dir="ltr" className="max-w-full self-start truncate font-mono text-code">
            {fullName}
          </span>
          {description ? (
            <span dir={textDirection(description, uiDir)} className="max-w-full truncate text-meta text-muted">
              {description}
            </span>
          ) : null}
        </span>
      </button>
      {repo.liveUrl ? (
        <Button size="sm" variant={liveVariant} className="shrink-0" aria-label={t('repo.openAppLabel')} onClick={() => onOpenLive(repo.liveUrl!)}>
          <PlayIcon aria-hidden className="size-3 fill-current" />
          {t('repo.openApp')}
        </Button>
      ) : (
        <Button size="sm" variant="secondary" className="shrink-0" onClick={onViewCode}>
          {t('repo.viewCode')}
        </Button>
      )}
      {template ? (
        <a href={template.href} target="_blank" rel="noopener noreferrer" onClick={template.onUse} className={cn(buttonVariants({ size: 'sm', variant: 'secondary' }), 'shrink-0')}>
          {t('repo.useTemplate')}
        </a>
      ) : null}
    </div>
  )
}
