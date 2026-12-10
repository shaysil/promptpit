import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { useSignOut } from './useSignOut'

/** The Sign out button of Settings and onboarding. */
export function SignOutButton() {
  const { t } = useTranslation()
  const { signOut, pending } = useSignOut()
  return (
    <Button variant="secondary" disabled={pending} onClick={() => void signOut()}>
      {t('auth.signOut')}
    </Button>
  )
}
