import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { profilePatchSchema, useCurrentUser, useData } from '@/data'
import { ProfileFields, profileProblem, type ProfileValues } from '@/features/profile/ProfileFields'
import { SignOutButton } from '@/features/settings/SignOutButton'
import { detectLanguage, setLanguage } from '@/i18n'
import { FormError, SubmitButton, useFieldErrors } from './form'
import { SignInHeader } from './SignInHeader'
import { useSubmit } from './useSubmit'

const LANGS = ['en', 'he'] as const

/** First-run profile setup (SPEC §6.2). RequireSession moves on to `next` once the account is onboarded. */
export function OnboardingPage() {
  const { t, i18n } = useTranslation()
  const { session } = useData()
  const user = useCurrentUser()
  // A field takes the suggested value until it is typed in (the handle shows as soon as the session is known).
  const [typed, setTyped] = useState<Partial<ProfileValues>>({})
  const values: ProfileValues = {
    displayName: '',
    handle: user?.handle ?? '',
    bio: '',
    githubUsername: '',
    website: '',
    ...typed,
  }
  const { handle, bio, githubUsername } = values
  const language = detectLanguage([i18n.language])
  const patch = { handle, bio, githubUsername, locale: language }

  const { onSubmit, pending, error } = useSubmit(
    () => {
      const issue = profilePatchSchema.safeParse(patch).error?.issues[0]
      return issue ? profileProblem(issue) : undefined
    },
    () => session.completeOnboarding(patch),
  )

  const { errorId, on } = useFieldErrors(error)

  return (
    <>
      <title>{`${t('auth.onboarding.title')} | ${t('app.name')}`}</title>
      <SignInHeader title={t('auth.onboarding.title')} display={false} />
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
        <ProfileFields
          values={values}
          onValue={(key, value) => setTyped((current) => ({ ...current, [key]: value }))}
          on={on}
          omit={['displayName', 'website']}
        />
        <fieldset>
          <legend className="mb-1 text-label">{t('settings.language.title')}</legend>
          <div className="flex gap-2">
            {LANGS.map((lang) => (
              <label
                key={lang}
                lang={lang}
                className="flex h-11 cursor-pointer items-center rounded-pill border border-line-strong bg-bg px-5 text-label has-checked:border-ink has-checked:bg-ink has-checked:text-bg has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus"
              >
                <input
                  type="radio"
                  name="language"
                  className="sr-only"
                  checked={language === lang}
                  onChange={() => void setLanguage(lang)}
                />
                {t(`settings.language.${lang}`)}
              </label>
            ))}
          </div>
        </fieldset>
        <FormError id={errorId} message={error} />
        <SubmitButton pending={pending}>{t('auth.onboarding.submit')}</SubmitButton>
      </form>
      <div className="flex justify-center">
        <SignOutButton />
      </div>
    </>
  )
}
