import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Avatar } from '@/components/Avatar'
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
        className={cn('inline-flex size-11 items-center justify-center rounded-pill', className)}
      >
        <Avatar name={name} size={38} variant="brand" />
      </Link>
    )
  }
  return (
    <Link
      to="/settings"
      className={cn('flex min-h-11 items-center gap-2.5 rounded-input px-2.5 py-2 hover:bg-surface', className)}
    >
      <span aria-hidden className="inline-flex">
        <Avatar name={name} variant="brand" />
      </span>
      <span className="flex min-w-0 flex-col leading-tight">
        <span dir="auto" className="truncate text-button font-semibold">
          {name}
        </span>
        <span className="text-meta text-muted-foreground">{t('nav.settings')}</span>
      </span>
    </Link>
  )
}
