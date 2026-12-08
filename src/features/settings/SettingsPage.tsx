import { useTranslation } from 'react-i18next'
import { PageHeader } from '@/components/PageHeader'
import { LanguageToggle } from '@/features/auth-ui/LanguageToggle'
import { SignOutButton } from './SignOutButton'

/** Placeholder screen until M8.2, with the language switch and sign out. */
export function SettingsPage() {
  const { t } = useTranslation()
  return (
    <>
      <PageHeader title={t('settings.title')} />
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <LanguageToggle />
        <SignOutButton />
      </div>
    </>
  )
}
