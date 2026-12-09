import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import type { OverlayState } from '@/app/overlay'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Composer } from './Composer'
import { postTypeParam } from './type-param'

/**
 * The compose overlay (SPEC §6.1, from 640 px): a dialog over the current page. Focus starts in the caption and goes
 * back to the button that opened it when the dialog closes. Closing keeps what was typed as the draft.
 */
export function ComposerDialog({ overlay, onClose }: { overlay: OverlayState; onClose(): void }) {
  const { t } = useTranslation()
  const captionRef = useRef<HTMLTextAreaElement>(null)
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent initialFocus={captionRef} className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle>{t('composer.title')}</DialogTitle>
          <DialogDescription className="sr-only">{t('composer.description')}</DialogDescription>
        </DialogHeader>
        <Composer initialType={postTypeParam(overlay.type)} captionRef={captionRef} onDone={onClose} />
      </DialogContent>
    </Dialog>
  )
}
