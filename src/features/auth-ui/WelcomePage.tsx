import { useTranslation } from 'react-i18next'
import { PageHeader } from '@/components/PageHeader'

/** Placeholder screen (M1.4). The real one replaces this body. */
export function WelcomePage() {
  const { t } = useTranslation()
  return <PageHeader title={t('auth.welcome.title')} />
}
