import { X } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { useData } from '@/data'
import { useInstallPrompt } from './useInstallPrompt'
import { countVisit } from './visits'

/**
 * The one-time install banner of Chromium browsers (SPEC §6.13): shown when the browser can install the app, from the
 * second app start, until it is dismissed or the app is installed. Install is its one primary action. A phone shows it
 * above the tab bar, a wider screen in the corner. It only counts the start and reads the prefs; the data layer keeps
 * them (`prefs.getUi` / `setUi`).
 */
export function InstallBanner() {
  const { t } = useTranslation()
  const { prefs } = useData()
  const { canPrompt, prompt } = useInstallPrompt()
  const [visits] = useState(() => countVisit(prefs))
  const [dismissed, setDismissed] = useState(() => prefs.getUi().installBannerDismissed)

  if (!canPrompt || visits < 2 || dismissed) return null

  const dismiss = () => {
    prefs.setUi({ installBannerDismissed: true })
    setDismissed(true)
  }
  const install = async () => {
    const outcome = await prompt()
    // An accepted install ends the offer; a refused prompt counts as the answer too, so the banner does not nag.
    if (outcome !== 'unavailable') dismiss()
  }

  return (
    <Card
      as="aside"
      aria-label={t('pwa.install.bannerLabel')}
      className="fixed inset-x-3 bottom-[var(--phone-bottom-clearance)] z-40 flex items-center gap-3 p-3 sm:inset-x-auto sm:bottom-6 sm:end-6 sm:w-[360px] min-[1120px]:bottom-[calc(24px+var(--dock-clearance))]"
    >
      <div className="min-w-0 flex-1">
        <p className="text-name">{t('pwa.install.title')}</p>
        <p className="text-meta text-muted">{t('pwa.install.bannerBody')}</p>
      </div>
      <Button size="sm" onClick={() => void install()}>
        {t('pwa.install.button')}
      </Button>
      <Button variant="ghost" size="icon-sm" aria-label={t('pwa.install.dismiss')} onClick={dismiss}>
        <X aria-hidden />
      </Button>
    </Card>
  )
}
