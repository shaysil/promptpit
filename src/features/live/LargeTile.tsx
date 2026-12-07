import { PlayIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { RepoRef } from '@shared/domain/types.ts'
import { tintFor } from '@shared/rules/avatar.ts'
import { textDirection } from '@shared/rules/direction.ts'
import { GitHubLogo } from '@/components/GitHubLogo'
import { Button } from '@/components/ui/button'
import { isolate } from '@/lib/bidi'
import { TINT_BG } from '@/lib/tints'
import { useUiDir } from '@/lib/useUiDir'
import { cn } from '@/lib/utils'

interface LargeTileProps {
  repo: RepoRef
  /** The author's display name; the tile shows the first name. */
  authorName: string
  onOpenLive: () => void
  onViewCode: () => void
  className?: string
}

/** "Maya Rosen" -> "Maya". */
export function firstNameOf(name: string): string {
  return name.trim().split(/\s+/)[0] ?? ''
}

/**
 * A project as a large tile (SPEC §6.4.3, CLEAN-PASS §5): the repo's tint, `owner/name`, the short name, two lines of
 * description, the author and one action. No circle and no initials: projects never look like people.
 */
export function LargeTile({ repo, authorName, onOpenLive, onViewCode, className }: LargeTileProps) {
  const { t } = useTranslation()
  const uiDir = useUiDir()
  const description = repo.snapshot?.description
  const firstName = firstNameOf(authorName)
  return (
    <article
      data-slot="large-tile"
      className={cn('relative flex min-w-0 flex-col gap-1.5 rounded-card p-4 text-on-tint', TINT_BG[tintFor(repo.name)], className)}
    >
      <span dir="ltr" className="flex max-w-full items-center gap-1.5 self-start font-mono text-code">
        <GitHubLogo className="size-3.5" />
        <span className="truncate">
          {repo.owner}/{repo.name}
        </span>
      </span>
      <h3 dir="ltr" className="max-w-full self-start truncate text-title">
        {repo.name}
      </h3>
      {description ? (
        <p dir={textDirection(description, uiDir)} className="line-clamp-2 text-meta break-words">
          {description}
        </p>
      ) : null}
      <div className="mt-auto flex items-center justify-between gap-2 pt-2">
        <span className="min-w-0 truncate text-meta">{firstName ? t('postCard.by', { name: isolate(firstName) }) : null}</span>
        {repo.liveUrl ? (
          <Button className="px-4" onClick={onOpenLive}>
            <PlayIcon aria-hidden className="size-3.5 fill-current" />
            {t('repo.openLive')}
          </Button>
        ) : (
          <Button variant="secondary" className="px-4" onClick={onViewCode}>
            {t('repo.viewCode')}
          </Button>
        )}
      </div>
    </article>
  )
}
