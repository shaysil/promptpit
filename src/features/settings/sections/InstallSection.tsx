import { useTranslation } from 'react-i18next'
import { useStorageEstimate } from '@/data'
import { isolate } from '@/lib/bidi'
import { SettingsSection } from './SettingsSection'

const MB = 1024 * 1024

/**
 * Install the app (SPEC §6.11, §6.13): the steps per platform and the Install button come with the PWA work (M9.3), so
 * for now one line says so. Storage used on this device is shown when the browser can say (SPEC §6.11).
 */
export function InstallSection() {
  const { t, i18n } = useTranslation()
  const estimate = useStorageEstimate()
  const used = estimate
    ? new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 }).format(estimate.usage / MB)
    : undefined
  return (
    <SettingsSection id="install" title={t('settings.install.title')} hint={t('settings.install.hint')}>
      {used === undefined ? null : (
        <p className="text-meta">{t('settings.install.storage', { mb: isolate(`${used} MB`) })}</p>
      )}
    </SettingsSection>
  )
}
