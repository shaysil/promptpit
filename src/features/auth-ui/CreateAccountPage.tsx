import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { LIMITS, PASSWORD_MAX, displayNameSchema, useData } from '@/data'
import { Field, FormError, PasswordField, SubmitButton, useFieldErrors } from './form'
import { safeNext, withNext } from './safe-next'
import { SignInFooter } from './SignInFooter'
import { SignInHeader } from './SignInHeader'
import { SocialButtons } from './SocialButtons'
import { useProviderButtons } from './useProviderButtons'
import { useSocialStart } from './useSocialStart'
import { useSubmit } from './useSubmit'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/**
 * Create account with the cohort's invite code (SPEC §6.2), the card's contents in the order of docs/design/SIGN-IN.md
 * §3; SignInLayout draws the page. SignedOutOnly moves on to onboarding.
 */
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

  return (
    <>
      <title>{`${t('auth.create.title')} | ${t('app.name')}`}</title>
      <SignInHeader title={t('auth.create.title')} />
      <form
        noValidate
        onSubmit={(event) => {
          social.clear()
          void form.onSubmit(event)
        }}
        className="flex flex-col gap-4"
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
        <PasswordField
          label={t('auth.password')}
          hint={t('auth.create.passwordHint')}
          autoComplete="new-password"
          errorId={on(!password, 'auth.error.weakPassword', 'auth.error.passwordTooLong')}
          value={password}
          onValue={setPassword}
        />
        <FormError id={errorId} message={form.error} />
        <SubmitButton pending={busy}>{t('auth.create.submit')}</SubmitButton>
        {/* The provider buttons need only the invite code, the first field. */}
        <SocialButtons
          {...providers}
          pending={busy}
          onPick={(provider) => {
            form.clear()
            void social.pick(provider)
          }}
        />
      </form>
      <SignInFooter lead={t('auth.create.haveAccount')} to={withNext('/welcome', next)}>
        {t('auth.create.signInInstead')}
      </SignInFooter>
    </>
  )
}
