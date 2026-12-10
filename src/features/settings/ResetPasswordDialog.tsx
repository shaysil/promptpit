import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { LIMITS, PASSWORD_MAX, useData } from '@/data'
import { Field, FormError, useFieldErrors } from '@/features/auth-ui/form'
import { useSubmit } from '@/features/auth-ui/useSubmit'

/**
 * The admin sets a new password and passes it on by hand (SPEC §6.12). The server also signs the person out and
 * disconnects GitHub and Google, so the dialog says so before and after. Give it a new `key` for each opening.
 */
export function ResetPasswordDialog({
  open,
  userId,
  name,
  onOpenChange,
}: {
  open: boolean
  userId: string
  name: string
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useTranslation()
  const { admin } = useData()
  const [password, setPassword] = useState('')
  const [done, setDone] = useState(false)
  const { onSubmit, pending, error } = useSubmit(
    () => {
      if (password.length < LIMITS.passwordMin) return 'auth.error.weakPassword'
      if (password.length > PASSWORD_MAX) return 'auth.error.passwordTooLong'
      return undefined
    },
    async () => {
      await admin.setPassword(userId, password)
      setDone(true)
    },
  )
  const { errorId, on } = useFieldErrors(error)
  const sending = pending && !done
  const close = () => {
    if (!sending) onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent showCloseButton={false} aria-busy={sending || undefined}>
        <DialogHeader>
          <DialogTitle dir="auto">{t('settings.accounts.resetTitle', { name })}</DialogTitle>
          {done ? null : <DialogDescription>{t('settings.accounts.resetBody')}</DialogDescription>}
        </DialogHeader>
        {done ? (
          <>
            <p role="status" className="text-meta">
              {t('settings.accounts.resetDone')}
            </p>
            <DialogFooter>
              {/* The field that had focus is gone. */}
              <Button ref={(node: HTMLElement | null) => node?.focus()} variant="secondary" onClick={close}>
                {t('common.close')}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <form noValidate onSubmit={(event) => void onSubmit(event)} className="flex flex-col gap-4">
            {/* Shown as typed: the admin has to pass it on. */}
            <Field
              label={t('settings.accounts.newPassword')}
              hint={t('auth.create.passwordHint')}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              errorId={on(false, 'auth.error.weakPassword', 'auth.error.passwordTooLong')}
              value={password}
              onValue={setPassword}
            />
            <FormError id={errorId} message={error} />
            <DialogFooter>
              <Button type="button" variant="secondary" disabled={sending} onClick={close}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" disabled={sending}>
                {t('settings.accounts.setPassword')}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
