import { useTranslation } from 'react-i18next'
import { GitHubLogo } from '@/components/GitHubLogo'
import { Button } from '@/components/ui/button'
import { openExternal } from '@/lib/openExternal'
import { cn } from '@/lib/utils'
import { sourcePath } from './source-path'

/**
 * Where a Code post's code came from (MK-spec §1): one line like the repo attachment, with the GitHub logo, the path
 * and one secondary Open on GitHub. The path is a web address, so it is left to right.
 */
export function CodeSource({ url, className }: { url: string; className?: string }) {
  const { t } = useTranslation()
  const path = sourcePath(url)
  if (!path) return null
  return (
    <div
      role="group"
      aria-label={t('postCard.code.source')}
      data-slot="code-source"
      className={cn('flex min-w-0 items-center gap-3 rounded-panel border border-line py-2 ps-3 pe-2 text-ink', className)}
    >
      <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-panel bg-surface">
        <GitHubLogo className="size-5" />
      </span>
      <span dir="ltr" className="min-w-0 flex-1 truncate text-start font-mono text-code">
        {path}
      </span>
      <Button size="sm" variant="secondary" className="shrink-0" onClick={() => openExternal(url)}>
        {t('repo.openOnGitHub')}
      </Button>
    </div>
  )
}
