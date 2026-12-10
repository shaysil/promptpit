import { useTranslation } from 'react-i18next'
import { Skeleton } from '@/components/ui/skeleton'
import { useCurrentUser } from '@/data'
import { ProfileEditForm } from '@/features/profile/ProfileEditForm'
import { SettingsSection } from './SettingsSection'

/** Your name, handle, bio, GitHub username and website (SPEC §6.11). The session is there before Settings opens. */
export function ProfileSection() {
  const { t } = useTranslation()
  const user = useCurrentUser()
  return (
    <SettingsSection id="profile" title={t('profile.title')}>
      {user ? (
        // Keyed by person: signing in as someone else on this screen starts from their profile.
        <ProfileEditForm key={user.id} user={user} />
      ) : (
        <div role="status" aria-label={t('auth.loading')}>
          <Skeleton className="h-40 w-full rounded-panel" />
        </div>
      )}
    </SettingsSection>
  )
}
