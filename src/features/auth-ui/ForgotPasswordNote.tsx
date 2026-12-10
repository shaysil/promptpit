import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'

/**
 * There is no email reset yet: the course admin sets a new password (SPEC §6.2, §6.12). A text link at the inline-end
 * under the password field (SIGN-IN.md §3); the note opens under it, the width of the form.
 */
export function ForgotPasswordNote() {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <div className="flex flex-col items-end gap-1">
      <Button type="button" variant="text" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} className="px-1">
        {t('auth.forgot.link')}
      </Button>
      <p id={id} hidden={!open} className="self-stretch rounded-panel bg-surface p-3 text-meta">
        {t('auth.forgot.note')}
      </p>
    </div>
  )
}
