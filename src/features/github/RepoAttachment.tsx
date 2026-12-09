import { PlayIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { RepoRef } from '@shared/domain/types.ts'
import { textDirection } from '@shared/rules/direction.ts'
import { GitHubLogo } from '@/components/GitHubLogo'
import { Button } from '@/components/ui/button'
import { useUiDir } from '@/lib/useUiDir'
import { cn } from '@/lib/utils'

interface RepoAttachmentProps {
  repo: RepoRef
  onViewCode: () => void
  onOpenLive: () => void
  className?: string
}

/**
 * A repo attached to a prompt post (NETWORK §4): one line with the GitHub logo on a 40 px square, `owner/name` and the
 * description (the part that opens the code viewer), then one pill: a primary Open app with a live URL, else a
 * secondary View code.
 */
export function RepoAttachment({ repo, onViewCode, onOpenLive, className }: RepoAttachmentProps) {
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
        <Button size="sm" className="shrink-0" aria-label={t('repo.openAppLabel')} onClick={onOpenLive}>
          <PlayIcon aria-hidden className="size-3 fill-current" />
          {t('repo.openApp')}
        </Button>
      ) : (
        <Button size="sm" variant="secondary" className="shrink-0" onClick={onViewCode}>
          {t('repo.viewCode')}
        </Button>
      )}
    </div>
  )
}
