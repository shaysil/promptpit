import { useTranslation } from 'react-i18next'
import { PageHeader } from '@/components/PageHeader'
import { Card } from '@/components/ui/card'
import { useCurrentUser } from '@/data'
import { LanguageToggle } from '@/features/auth-ui/LanguageToggle'
import { AdminAccounts } from './AdminAccounts'
import { ConnectedSignIns } from './ConnectedSignIns'
import { SignOutButton } from './SignOutButton'

/** Settings (SPEC §6.11). Profile, theme, alerts, install and Change password come with M8.2. */
export function SettingsPage() {
  const { t } = useTranslation()
  const me = useCurrentUser()
  return (
    <div className="mx-auto max-w-[720px]">
      <PageHeader title={t('settings.title')} placeholder={false} />
      <div className="mt-4 flex flex-col gap-4">
        <ConnectedSignIns />
        <Card className="flex flex-wrap items-center gap-3">
          <LanguageToggle />
          <SignOutButton />
        </Card>
        {/* By role, not by what the list says: for a member it stays loading and asks nothing. */}
        {me?.role === 'admin' ? <AdminAccounts myId={me.id} /> : null}
      </div>
    </div>
  )
}
