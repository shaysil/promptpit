import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { useStorageEstimate } from '@/data/screen-hooks'
import { InstallSteps } from '@/features/pwa/InstallSteps'
import { currentPlatform, isStandalone } from '@/features/pwa/platform'
import { useInstallPrompt } from '@/features/pwa/useInstallPrompt'
import { isolate } from '@/lib/bidi'
import { SettingsSection } from './SettingsSection'

const MB = 1e6

/**
 * Install the app (SPEC §6.11, §6.13): the steps for this device's platform, an Install app button where the browser
 * offers one, and the storage used on this device when the browser can say. Installed already: one line says so.
 */
export function InstallSection() {
  const { t, i18n } = useTranslation()
  const estimate = useStorageEstimate()
  const { canPrompt, prompt } = useInstallPrompt()
  const installed = isStandalone()
  const used = estimate
    ? new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 }).format(estimate.usage / MB)
    : undefined
  return (
    <SettingsSection id="install" title={t('settings.install.title')} hint={t('settings.install.hint')}>
      <div className="flex flex-col gap-3">
        {installed ? (
          <p className="text-body">{t('pwa.install.installed')}</p>
        ) : (
          <>
            <InstallSteps platform={currentPlatform()} />
            {canPrompt ? (
              <div>
                <Button size="sm" onClick={() => void prompt()}>
                  {t('pwa.install.button')}
                </Button>
              </div>
            ) : null}
          </>
        )}
        {used === undefined ? null : (
          <p className="text-meta">{t('settings.install.storage', { mb: isolate(`${used} MB`) })}</p>
        )}
      </div>
    </SettingsSection>
  )
}
