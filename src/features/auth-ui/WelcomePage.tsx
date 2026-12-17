import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router'
import { idleSignedOut, useData } from '@/data'
import { Field, FormError, PasswordField, SubmitButton, useFieldErrors } from './form'
import { ForgotPasswordNote } from './ForgotPasswordNote'
import { safeNext, withNext } from './safe-next'
import { SignInFooter } from './SignInFooter'
import { SignInHeader } from './SignInHeader'
import { SocialButtons } from './SocialButtons'
import { useProviderButtons } from './useProviderButtons'
import { useSocialStart } from './useSocialStart'
import { useSubmit } from './useSubmit'

/**
 * Sign in (SPEC §6.2), the card's contents in the order of docs/design/SIGN-IN.md §3; SignInLayout draws the page.
 * SignedOutOnly moves on once the session exists.
 */
export function WelcomePage() {
  const { t } = useTranslation()
  const { session } = useData()
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  const providers = useProviderButtons()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const form = useSubmit(
    () => (email.trim() && password ? undefined : 'auth.error.missing'),
    () => session.signIn(email.trim(), password),
  )
  const social = useSocialStart(
    () => undefined,
    (provider) => session.startSocial(provider, { next }),
  )
  // Read once: the flag goes when someone signs in, and the notice goes with this page.
  const [idleNotice] = useState(idleSignedOut)
  const busy = form.pending || social.pending
  const createPath = withNext('/welcome/create', next)

  const { errorId, on } = useFieldErrors(form.error)

  return (
    <>
      <title>{`${t('auth.welcome.title')} | ${t('app.name')}`}</title>
      <SignInHeader title={t('auth.welcome.title')} tagline={t('auth.welcome.tagline')} />
      {idleNotice ? (
        <p role="status" className="m-0 mb-4 rounded-panel bg-surface p-3 text-meta">
          {t('auth.idleSignedOut')}
        </p>
      ) : null}
      <form
        noValidate
        onSubmit={(event) => {
          social.clear()
          void form.onSubmit(event)
        }}
        className="flex flex-col gap-4"
      >
        <Field
          label={t('auth.email')}
          type="email"
          dir="ltr"
          autoComplete="email"
          errorId={on(!email.trim(), 'auth.error.badCredentials')}
          value={email}
          onValue={setEmail}
        />
        <div className="-mb-2 flex flex-col">
          <PasswordField
            label={t('auth.password')}
            autoComplete="current-password"
            errorId={on(!password, 'auth.error.badCredentials')}
            value={password}
            onValue={setPassword}
          />
          <ForgotPasswordNote />
        </div>
        <FormError id={errorId} message={form.error} />
        <SubmitButton pending={busy}>{t('auth.signIn')}</SubmitButton>
        {/* A provider's message sits next to the buttons it is about, also one that came back in the address. */}
        <FormError message={social.error}>
          {social.error === 'auth.social.noAccount' ? (
            <Link to={createPath} className="inline-flex min-h-11 items-center underline">
              {t(social.error)}
            </Link>
          ) : null}
        </FormError>
        <SocialButtons
          {...providers}
          pending={busy}
          onPick={(provider) => {
            form.clear()
            void social.pick(provider)
          }}
        />
      </form>
      <SignInFooter lead={t('auth.welcome.noAccount')} to={createPath}>
        {t('auth.create.link')}
      </SignInFooter>
    </>
  )
}
