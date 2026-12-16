import { useTranslation } from 'react-i18next'
import { useConnectedProviders } from '@/data/screen-hooks'
import { SignOutButton } from '../SignOutButton'
import { ChangePassword } from './ChangePassword'
import { SettingsSection } from './SettingsSection'

/**
 * Change password (only for an account that has one: nothing while that is read, and nothing when it cannot be) and
 * Sign out (SPEC §6.11). Connected sign-ins is the card under this one.
 */
export function AccountSection() {
  const { t } = useTranslation()
  const connected = useConnectedProviders()
  const hasPassword = connected.data?.includes('credential') === true
  return (
    <SettingsSection id="account" title={t('settings.account.title')}>
      {hasPassword ? (
        <div className="mb-4 border-b border-line pb-4">
          <ChangePassword />
        </div>
      ) : null}
      <SignOutButton />
    </SettingsSection>
  )
}
