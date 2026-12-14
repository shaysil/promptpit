import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { avatarSources } from '@shared/rules/avatar.ts'
import { textDirection } from '@shared/rules/direction.ts'
import { Avatar } from '@/components/Avatar'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type { User } from '@/data/types'
import { useUiDir } from '@/lib/useUiDir'
import type { Receipt } from './thread-model'

/**
 * Under my message the others have read (RC-spec §4). A direct chat says "Seen". A group says "Seen by N", a button that
 * opens the list of readers in a dialog (the dialog traps focus and returns it to the button). It sits at the inline-end,
 * under the bubble.
 */
export function ReceiptLine({ receipt, kind }: { receipt: Receipt; kind: 'direct' | 'group' }) {
  const { t } = useTranslation()
  const uiDir = useUiDir()
  const [open, setOpen] = useState(false)
  const count = receipt.readers.length
  return (
    <div data-slot="receipt-line" className="flex justify-end px-1 text-small text-muted">
      {kind === 'direct' ? (
        <span>{t('chat.receipt.seen')}</span>
      ) : (
        <>
          <button type="button" onClick={() => setOpen(true)} className="min-h-11 rounded-pill px-2 text-small text-muted hover:text-ink hover:underline">
            {t('chat.receipt.seenBy', { count })}
          </button>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{t('chat.receipt.readers')}</DialogTitle>
              </DialogHeader>
              <ul className="m-0 flex list-none flex-col gap-1 p-0">
                {receipt.readers.map((person: User) => (
                  <li key={person.id} className="flex min-h-11 items-center gap-3">
                    <Avatar name={person.displayName} handle={person.handle || undefined} {...avatarSources(person)} size={32} decorative />
                    <span dir={textDirection(person.displayName, uiDir)} className="min-w-0 truncate text-label">
                      {person.displayName}
                    </span>
                  </li>
                ))}
              </ul>
            </DialogContent>
          </Dialog>
        </>
      )}
    </div>
  )
}
