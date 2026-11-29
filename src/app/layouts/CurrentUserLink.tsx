import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { AvatarPlate } from '@/components/AvatarPlate'
import { cn } from '@/lib/utils'

/**
 * The current user, as a link to Settings. A placeholder person until the session exists (M2):
 * the name is the i18n'd "Demo user". With `showName` the name and the destination are visible text.
 */
export function CurrentUserLink({ showName = false, className }: { showName?: boolean; className?: string }) {
  const { t } = useTranslation()
  const name = t('app.demoUser')
  if (!showName) {
    return (
      <Link
        to="/settings"
        aria-label={t('nav.settings')}
        title={t('nav.settings')}
        className={cn('inline-flex size-11 items-center justify-center rounded-control', className)}
      >
        <AvatarPlate name={name} size="sm" tone="brand" />
      </Link>
    )
  }
  return (
    <Link
      to="/settings"
      className={cn('flex min-h-11 items-center gap-2.5 rounded-control p-1.5 hover:bg-line/50', className)}
    >
      <span aria-hidden className="inline-flex">
        <AvatarPlate name={name} tone="brand" />
      </span>
      <span className="flex min-w-0 flex-col leading-tight">
        <span dir="auto" className="truncate font-semibold wdth-108">
          {name}
        </span>
        <span className="text-xs text-muted-foreground">{t('nav.settings')}</span>
      </span>
    </Link>
  )
}
