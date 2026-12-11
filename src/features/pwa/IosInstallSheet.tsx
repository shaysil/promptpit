import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { useData } from '@/data'
import { InstallSteps } from './InstallSteps'
import { currentPlatform, isStandalone } from './platform'

/**
 * The one-time install sheet on iPhone and iPad (SPEC §6.13): "Install PromptPit: tap Share, then Add to Home Screen".
 * iOS has no install-prompt API, so this only shows in Safari (not standalone) until it is closed once; Got it, the
 * close button and a tap outside all count as closing it. The same steps are in Settings.
 */
export function IosInstallSheet() {
  const { t } = useTranslation()
  const { prefs } = useData()
  const [open, setOpen] = useState(() => currentPlatform() === 'ios' && !isStandalone() && !prefs.getUi().iosSheetDismissed)

  const close = () => {
    prefs.setUi({ iosSheetDismissed: true })
    setOpen(false)
  }

  return (
    <Sheet open={open} onOpenChange={(next) => (next ? setOpen(true) : close())}>
      <SheetContent side="bottom">
        <SheetHeader>
          <SheetTitle>{t('pwa.install.title')}</SheetTitle>
          <SheetDescription>{t('pwa.install.iosLead')}</SheetDescription>
        </SheetHeader>
        <div className="px-4">
          <InstallSteps platform="ios" />
        </div>
        <SheetFooter>
          <Button onClick={close}>{t('pwa.install.gotIt')}</Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}
