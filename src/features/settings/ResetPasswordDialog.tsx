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

// Not `disabled`, as in ConfirmDialog: focus stays where it is while the request runs.
const HELD = 'aria-disabled:pointer-events-none aria-disabled:opacity-50'

/**
 * The admin sets a new password and passes it on by hand (SPEC §6.12). The server also signs the person out and
 * disconnects GitHub and Google, so the dialog says so before and after. Mounted only while open: the password lives
 * in its state and nowhere else.
 */
export function ResetPasswordDialog({
  userId,
  name,
  onClose,
}: {
  userId: string
  name: string
  onClose: () => void
}) {
  const { t } = useTranslation()
  const { admin } = useData()
  const [password, setPassword] = useState('')
  /** The password that was set, once it is. */
  const [done, setDone] = useState<string>()
  const { onSubmit, pending, error } = useSubmit(
    () => {
      if (password.length < LIMITS.passwordMin) return 'auth.error.weakPassword'
      if (password.length > PASSWORD_MAX) return 'auth.error.passwordTooLong'
      return undefined
    },
    async () => {
      await admin.setPassword(userId, password)
      setDone(password)
    },
  )
  const { errorId, on } = useFieldErrors(error)
  const sending = pending && done === undefined
  const close = () => {
    if (!sending) onClose()
  }

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent showCloseButton={false} aria-busy={sending || undefined}>
        <DialogHeader>
          <DialogTitle>{t('settings.accounts.resetTitle', { name })}</DialogTitle>
          {done === undefined ? <DialogDescription>{t('settings.accounts.resetBody')}</DialogDescription> : null}
        </DialogHeader>
        {done !== undefined ? (
          <>
            <p role="status" className="text-meta">
              {t('settings.accounts.resetDone')}
            </p>
            <div className="flex flex-col gap-1">
              <span className="text-label">{t('settings.accounts.newPassword')}</span>
              <span
                dir="ltr"
                className="rounded-panel border border-line-strong p-3 font-mono text-body break-all whitespace-pre-wrap select-all rtl:text-end"
              >
                {done}
              </span>
            </div>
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
              dir="ltr"
              className="font-mono"
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              errorId={on(false, 'auth.error.weakPassword', 'auth.error.passwordTooLong')}
              value={password}
              onValue={setPassword}
            />
            <FormError id={errorId} message={error}>
              {/* The sign-up message speaks of "your password"; this one is someone else's. */}
              {error === 'auth.error.passwordTooLong' ? t('settings.accounts.passwordTooLong') : undefined}
            </FormError>
            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                aria-disabled={sending || undefined}
                className={HELD}
                onClick={close}
              >
                {t('common.cancel')}
              </Button>
              <Button type="submit" aria-disabled={sending || undefined} className={HELD}>
                {t('settings.accounts.setPassword')}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
