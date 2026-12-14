import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { PageHeader } from '@/components/PageHeader'
import { useSession } from '@/data'
import { AdminAccounts } from './AdminAccounts'
import { ConnectedSignIns } from './ConnectedSignIns'
import { DemoTools } from './DemoTools'
import { AccountSection } from './sections/AccountSection'
import { AlertsSection } from './sections/AlertsSection'
import { InstallSection } from './sections/InstallSection'
import { LanguageSection } from './sections/LanguageSection'
import { PrivacySection } from './sections/PrivacySection'
import { ProfileSection } from './sections/ProfileSection'
import { ThemeSection } from './sections/ThemeSection'
import { useSectionAnchor } from './useSectionAnchor'

/**
 * Settings (SPEC §6.11, NETWORK §2): one centred column of white cards, 560 px at most, each section an anchor:
 * `#profile #language #theme #alerts #privacy #install #account #accounts #demo`. The demo tools show only in local development
 * (DemoTools decides).
 */
export function SettingsPage() {
  const { t } = useTranslation()
  const { data } = useSession()
  useSectionAnchor()
  // The last answer about who is signed in. Offline there is none, and the accounts card and its open dialog have to
  // stay (§6.13). Signing out or in as someone else is an answer, so a member never inherits the card.
  const [known, setKnown] = useState(data)
  if (data !== undefined && data !== known) setKnown(data)
  const me = known?.user
  return (
    <div data-slot="settings" className="mx-auto flex w-full max-w-[560px] flex-col gap-4 max-sm:gap-2">
      <div className="min-h-11 max-sm:px-1.5">
        <PageHeader title={t('settings.title')} placeholder={false} />
      </div>
      <ProfileSection />
      <LanguageSection />
      <ThemeSection />
      <AlertsSection />
      <PrivacySection />
      <InstallSection />
      <AccountSection />
      <ConnectedSignIns />
      {/* By role, not by what the list says: for a member it stays loading and asks nothing. */}
      {me?.role === 'admin' ? <AdminAccounts key={me.id} myId={me.id} /> : null}
      <DemoTools />
    </div>
  )
}
