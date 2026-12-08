import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router'
import { Button, buttonVariants } from '@/components/ui/button'
import { useData } from '@/data'
import { cn } from '@/lib/utils'
import { Field, FormError, useFieldErrors } from './form'
import { ForgotPasswordNote } from './ForgotPasswordNote'
import { LanguageToggle } from './LanguageToggle'
import { safeNext, withNext } from './safe-next'
import { useSubmit } from './useSubmit'

/** Sign in (SPEC §6.2). SignedOutOnly moves on once the session exists. */
export function WelcomePage() {
  const { t } = useTranslation()
  const { session } = useData()
  const [params] = useSearchParams()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const { onSubmit, pending, error } = useSubmit(
    () => (email.trim() && password ? undefined : 'auth.error.missing'),
    () => session.signIn(email.trim(), password),
  )

  const { errorId, on } = useFieldErrors(error)

  return (
    <>
      <title>{`${t('auth.welcome.title')} | ${t('app.name')}`}</title>
      <h1 className="text-title">{t('auth.welcome.title')}</h1>
      <p className="mt-1 text-muted-foreground">{t('auth.welcome.tagline')}</p>
      <form noValidate onSubmit={onSubmit} className="mt-5 flex flex-col gap-4">
        <Field
          label={t('auth.email')}
          type="email"
          dir="ltr"
          autoComplete="email"
          errorId={on(!email.trim(), 'auth.error.badCredentials')}
          value={email}
          onValue={setEmail}
        />
        <Field
          label={t('auth.password')}
          type="password"
          autoComplete="current-password"
          errorId={on(!password, 'auth.error.badCredentials')}
          value={password}
          onValue={setPassword}
        />
        <FormError id={errorId} message={error} />
        <Button type="submit" size="lg" disabled={pending}>
          {t('auth.signIn')}
        </Button>
      </form>
      <div className="mt-3 flex flex-col items-center gap-2">
        <ForgotPasswordNote />
        <Link
          to={withNext('/welcome/create', safeNext(params.get('next')))}
          className={cn(buttonVariants({ variant: 'secondary', className: 'w-full' }))}
        >
          {t('auth.create.link')}
        </Link>
        <LanguageToggle />
      </div>
    </>
  )
}
