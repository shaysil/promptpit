import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router'
import { Button, buttonVariants } from '@/components/ui/button'
import { LIMITS, PASSWORD_MAX, displayNameSchema, useData } from '@/data'
import { cn } from '@/lib/utils'
import { Field, FormError, useFieldErrors } from './form'
import { LanguageToggle } from './LanguageToggle'
import { safeNext, withNext } from './safe-next'
import { SocialButtons } from './SocialButtons'
import { useProviderButtons } from './useProviderButtons'
import { useSocialStart } from './useSocialStart'
import { useSubmit } from './useSubmit'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Create account with the cohort's invite code (SPEC §6.2). SignedOutOnly moves on to onboarding. */
export function CreateAccountPage() {
  const { t } = useTranslation()
  const { session } = useData()
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  const providers = useProviderButtons()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [inviteCode, setInviteCode] = useState('')
  const form = useSubmit(
    () => {
      if (!name.trim() || !email.trim() || !password || !inviteCode.trim()) return 'auth.error.missing'
      if (!displayNameSchema.safeParse(name).success) return 'auth.error.nameTooLong'
      if (!EMAIL.test(email.trim())) return 'auth.error.email'
      if (password.length < LIMITS.passwordMin) return 'auth.error.weakPassword'
      // No maxLength on the input: it would cut a pasted password short without saying so.
      if (password.length > PASSWORD_MAX) return 'auth.error.passwordTooLong'
      return undefined
    },
    () => session.signUp({ name: name.trim(), email: email.trim(), password, inviteCode: inviteCode.trim() }),
  )

  // The provider gives the name and email, so only the code is needed.
  const social = useSocialStart(
    () => (inviteCode.trim() ? undefined : 'auth.error.inviteMissing'),
    (provider) => session.startSocial(provider, { next, inviteCode: inviteCode.trim() }),
  )
  const busy = form.pending || social.pending

  const { errorId, on } = useFieldErrors(form.error)
  // A message from the provider buttons sits under the code field and is only ever about that field.
  const { errorId: socialErrorId, on: onSocial } = useFieldErrors(social.error)
  const buttons = (
    <SocialButtons
      {...providers}
      pending={busy}
      onPick={(provider) => {
        form.clear()
        void social.pick(provider)
      }}
    />
  )

  return (
    <>
      <title>{`${t('auth.create.title')} | ${t('app.name')}`}</title>
      <h1 className="text-title">{t('auth.create.title')}</h1>
      <form
        noValidate
        onSubmit={(event) => {
          social.clear()
          void form.onSubmit(event)
        }}
        className="mt-5 flex flex-col gap-4"
      >
        <Field
          label={t('auth.create.inviteCode')}
          hint={t('auth.create.inviteHint')}
          autoComplete="off"
          autoCapitalize="none"
          errorId={
            on(!inviteCode.trim(), 'auth.error.badInvite') ?? onSocial(!inviteCode.trim(), 'auth.error.badInvite')
          }
          value={inviteCode}
          onValue={setInviteCode}
        />
        <FormError id={socialErrorId} message={social.error} />
        {providers.below ? null : buttons}
        <Field
          label={t('auth.name')}
          autoComplete="name"
          errorId={on(!name.trim(), 'auth.error.nameTooLong')}
          value={name}
          onValue={setName}
        />
        <Field
          label={t('auth.email')}
          type="email"
          dir="ltr"
          autoComplete="email"
          errorId={on(!email.trim(), 'auth.error.email', 'auth.error.emailTaken')}
          value={email}
          onValue={setEmail}
        />
        <Field
          label={t('auth.password')}
          hint={t('auth.create.passwordHint')}
          type="password"
          autoComplete="new-password"
          errorId={on(!password, 'auth.error.weakPassword', 'auth.error.passwordTooLong')}
          value={password}
          onValue={setPassword}
        />
        <FormError id={errorId} message={form.error} />
        <Button type="submit" size="lg" disabled={busy}>
          {t('auth.create.submit')}
        </Button>
        {providers.below ? buttons : null}
      </form>
      <div className="mt-3 flex flex-col items-center gap-2">
        <Link to={withNext('/welcome', next)} className={cn(buttonVariants({ variant: 'text' }))}>
          {t('auth.create.signInInstead')}
        </Link>
        <LanguageToggle />
      </div>
    </>
  )
}
