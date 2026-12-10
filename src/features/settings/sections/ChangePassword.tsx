import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { LIMITS, PASSWORD_MAX, useData } from '@/data'
import { FormError, PasswordField, useFieldErrors } from '@/features/auth-ui/form'
import { useSubmit } from '@/features/auth-ui/useSubmit'

/**
 * Current and new password (SPEC §6.11). The server signs the other devices out. A wrong current password reads
 * "That password doesn't match." (the sign-in message speaks of an email). Only for an account that has a password.
 */
export function ChangePassword() {
  const { t } = useTranslation()
  const { session } = useData()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [done, setDone] = useState(false)
  const edited = (set: (value: string) => void) => (value: string) => {
    setDone(false)
    set(value)
  }

  const { onSubmit, pending, error } = useSubmit(
    () => {
      if (current === '' || next === '') return 'auth.error.missing'
      if (next.length < LIMITS.passwordMin) return 'auth.error.weakPassword'
      if (next.length > PASSWORD_MAX) return 'auth.error.passwordTooLong'
      return undefined
    },
    async () => {
      await session.changePassword(current, next)
      setCurrent('')
      setNext('')
      setDone(true)
    },
    { staysOnPage: true },
  )
  const { errorId, on } = useFieldErrors(error)

  return (
    <form noValidate onSubmit={(event) => void onSubmit(event)} className="flex flex-col gap-4">
      <h3 className="text-label">{t('settings.account.changePassword')}</h3>
      <PasswordField
        label={t('settings.account.currentPassword')}
        autoComplete="current-password"
        errorId={on(current === '', 'auth.error.badCredentials')}
        value={current}
        onValue={edited(setCurrent)}
      />
      <PasswordField
        label={t('settings.account.newPassword')}
        hint={t('auth.create.passwordHint')}
        autoComplete="new-password"
        errorId={on(next === '', 'auth.error.weakPassword', 'auth.error.passwordTooLong')}
        value={next}
        onValue={edited(setNext)}
      />
      <FormError id={errorId} message={error}>
        {error === 'auth.error.badCredentials' ? t('settings.account.wrongPassword') : undefined}
      </FormError>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="submit"
          disabled={pending}
          focusableWhenDisabled
          className="aria-disabled:opacity-50 aria-disabled:hover:bg-brand"
        >
          {t('settings.account.changePassword')}
        </Button>
        <div role="status" className="text-meta text-success empty:hidden">
          {done ? t('settings.account.passwordChanged') : null}
        </div>
      </div>
    </form>
  )
}
