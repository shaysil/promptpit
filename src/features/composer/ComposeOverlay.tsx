import { useTranslation } from 'react-i18next'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type { OverlayState } from '@/app/overlay'

/** Placeholder composer dialog for tablet and desktop (SPEC §6.1). The real composer arrives in M3. */
export function ComposeOverlay({ onClose }: { overlay: OverlayState; onClose(): void }) {
  const { t } = useTranslation()
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('composer.title')}</DialogTitle>
          <DialogDescription>{t('app.comingSoon')}</DialogDescription>
        </DialogHeader>
      </DialogContent>
    </Dialog>
  )
}
