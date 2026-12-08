import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { LIMITS, charCount, profilePatchSchema, useCurrentUser, useData } from '@/data'
import { SignOutButton } from '@/features/settings/SignOutButton'
import { detectLanguage, setLanguage } from '@/i18n'
import { Field, FormError, Labelled, useFieldErrors } from './form'
import { useSubmit } from './useSubmit'

const LANGS = ['en', 'he'] as const

const FIELD_ERRORS = {
  handle: 'auth.error.handleInvalid',
  bio: 'auth.error.bioTooLong',
  githubUsername: 'auth.error.github',
} as const

/** First-run profile setup (SPEC §6.2). RequireSession moves on to `next` once the account is onboarded. */
export function OnboardingPage() {
  const { t, i18n } = useTranslation()
  const { session } = useData()
  const user = useCurrentUser()
  // Undefined until typed, so the suggested handle shows as soon as the session is known.
  const [typed, setHandle] = useState<string>()
  const handle = typed ?? user?.handle ?? ''
  const [bio, setBio] = useState('')
  const [githubUsername, setGithubUsername] = useState('')
  const language = detectLanguage([i18n.language])
  const patch = { handle, bio, githubUsername, locale: language }

  const { onSubmit, pending, error } = useSubmit(
    () => {
      const issue = profilePatchSchema.safeParse(patch).error?.issues[0]
      if (!issue) return undefined
      // A reserved handle reads as taken.
      if (issue.message === 'reserved_handle') return 'auth.error.handleTaken'
      return FIELD_ERRORS[issue.path[0] as keyof typeof FIELD_ERRORS] ?? 'common.actionFailed'
    },
    () => session.completeOnboarding(patch),
  )

  const { errorId, on } = useFieldErrors(error)

  return (
    <>
      <title>{`${t('auth.onboarding.title')} | ${t('app.name')}`}</title>
      <h1 className="text-title">{t('auth.onboarding.title')}</h1>
      <form noValidate onSubmit={onSubmit} className="mt-5 flex flex-col gap-4">
        <Field
          label={t('auth.onboarding.handle')}
          hint={t('auth.onboarding.handleHint')}
          dir="ltr"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          errorId={on(false, 'auth.error.handleInvalid', 'auth.error.handleTaken')}
          value={handle}
          onValue={setHandle}
        />
        <Labelled
          label={t('auth.onboarding.bio')}
          hint={t('auth.onboarding.bioCount', { used: charCount(bio), max: LIMITS.bio })}
          errorId={on(false, 'auth.error.bioTooLong')}
        >
          {(ids) => <Textarea {...ids} dir="auto" value={bio} onChange={(e) => setBio(e.target.value)} />}
        </Labelled>
        <Field
          label={t('auth.onboarding.github')}
          dir="ltr"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          errorId={on(false, 'auth.error.github')}
          value={githubUsername}
          onValue={setGithubUsername}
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
        <Button type="submit" size="lg" disabled={pending}>
          {t('auth.onboarding.submit')}
        </Button>
      </form>
      <div className="mt-3 flex justify-center">
        <SignOutButton />
      </div>
    </>
  )
}
