import { Settings } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { buttonVariants } from '@/components/ui/button'
import { useCurrentUser } from '@/data'
import { cn } from '@/lib/utils'

/** Placeholder screen (M1.4). Your own profile has the only way to Settings (SPEC §6.1). */
export function ProfilePage() {
  const { t } = useTranslation()
  const { handle } = useParams()
  const me = useCurrentUser()
  return (
    <>
      <PageHeader title={t('profile.title')} />
      {handle === 'me' || (me && handle === me.handle) ? (
        <Link to="/settings" className={cn(buttonVariants({ variant: 'secondary', className: 'mt-4' }))}>
          <Settings aria-hidden="true" />
          {t('settings.title')}
        </Link>
      ) : null}
    </>
  )
}
