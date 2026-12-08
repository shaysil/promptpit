import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router'
import { Button, buttonVariants } from '@/components/ui/button'
import { LIMITS, displayNameSchema, useData } from '@/data'
import { cn } from '@/lib/utils'
import { Field, FormError } from './form'
import { LanguageToggle } from './LanguageToggle'
import { safeNext, withNext } from './safe-next'
import { useSubmit } from './useSubmit'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Create account with the cohort's invite code (SPEC §6.2). SignedOutOnly moves on to onboarding. */
export function CreateAccountPage() {
  const { t } = useTranslation()
  const { session } = useData()
  const [params] = useSearchParams()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [inviteCode, setInviteCode] = useState('')
  const { onSubmit, pending, error } = useSubmit(
    () => {
      if (!name.trim() || !email.trim() || !password || !inviteCode.trim()) return 'auth.error.missing'
      if (!displayNameSchema.safeParse(name).success) return 'auth.error.nameTooLong'
      if (!EMAIL.test(email.trim())) return 'auth.error.email'
      if (password.length < LIMITS.passwordMin) return 'auth.error.weakPassword'
      return undefined
    },
    () => session.signUp({ name: name.trim(), email: email.trim(), password, inviteCode: inviteCode.trim() }),
  )

  return (
    <>
      <title>{`${t('auth.create.title')} | ${t('app.name')}`}</title>
      <h1 className="text-title">{t('auth.create.title')}</h1>
      <form noValidate onSubmit={onSubmit} className="mt-5 flex flex-col gap-4">
        <Field label={t('auth.name')} autoComplete="name" value={name} onValue={setName} />
        <Field label={t('auth.email')} type="email" dir="ltr" autoComplete="email" value={email} onValue={setEmail} />
        <Field
          label={t('auth.password')}
          hint={t('auth.create.passwordHint')}
          type="password"
          autoComplete="new-password"
          value={password}
          onValue={setPassword}
        />
        <Field
          label={t('auth.create.inviteCode')}
          hint={t('auth.create.inviteHint')}
          autoComplete="off"
          autoCapitalize="none"
          value={inviteCode}
          onValue={setInviteCode}
        />
        <FormError message={error} />
        <Button type="submit" size="lg" disabled={pending}>
          {t('auth.create.submit')}
        </Button>
      </form>
      <div className="mt-3 flex flex-col items-center gap-2">
        <Link to={withNext('/welcome', safeNext(params.get('next')))} className={cn(buttonVariants({ variant: 'text' }))}>
          {t('auth.create.signInInstead')}
        </Link>
        <LanguageToggle />
      </div>
    </>
  )
}
