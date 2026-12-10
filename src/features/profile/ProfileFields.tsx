import { useTranslation } from 'react-i18next'
import { Textarea } from '@/components/ui/textarea'
import { LIMITS, charCount } from '@/data'
import type { AuthErrorKey } from '@/features/auth-ui/auth-error'
import { Field, Labelled, type useFieldErrors } from '@/features/auth-ui/form'

export interface ProfileValues {
  displayName: string
  handle: string
  bio: string
  githubUsername: string
  website: string
}

/** The message for the first thing the schema refuses. A reserved handle reads as taken. */
export function profileProblem(issue: { path: PropertyKey[]; message: string; code: string }): AuthErrorKey {
  const { message } = issue
  switch (issue.path[0]) {
    case 'displayName':
      return issue.code === 'too_big' ? 'auth.error.nameTooLong' : 'auth.error.nameMissing'
    case 'handle':
      return message === 'reserved_handle' ? 'auth.error.handleTaken' : 'auth.error.handleInvalid'
    case 'bio':
      return 'auth.error.bioTooLong'
    case 'githubUsername':
      return 'auth.error.github'
    case 'website':
      return 'auth.error.website'
    default:
      return 'common.actionFailed'
  }
}

interface ProfileFieldsProps {
  values: ProfileValues
  onValue: (key: keyof ProfileValues, value: string) => void
  /** From `useFieldErrors`: marks the failing field. */
  on: ReturnType<typeof useFieldErrors>['on']
  /** Leave out the name and website (first-run setup asks only for the handle, bio and GitHub username). */
  omit?: readonly ('displayName' | 'website')[]
}

/**
 * The profile fields (SPEC §6.2, §6.9, §6.11) shared by Settings (`ProfileEditForm`) and first-run onboarding: name,
 * handle, short bio, GitHub username and website, in that order. The caller owns the values, the submit and its button.
 */
export function ProfileFields({ values, onValue, on, omit = [] }: ProfileFieldsProps) {
  const { t } = useTranslation()
  const bio = charCount(values.bio.trim())
  return (
    <>
      {omit.includes('displayName') ? null : (
        <Field
          label={t('profile.form.name')}
          autoComplete="name"
          errorId={on(false, 'auth.error.nameMissing', 'auth.error.nameTooLong')}
          value={values.displayName}
          onValue={(value) => onValue('displayName', value)}
        />
      )}
      <Field
        label={t('profile.form.handle')}
        hint={t('profile.form.handleHint')}
        dir="ltr"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        errorId={on(false, 'auth.error.handleInvalid', 'auth.error.handleTaken')}
        value={values.handle}
        onValue={(value) => onValue('handle', value)}
      />
      <Labelled
        label={t('profile.form.bio')}
        hint={
          <span className={bio > LIMITS.bio ? 'text-danger' : undefined}>
            {t('profile.form.bioCount', { used: bio, max: LIMITS.bio })}
          </span>
        }
        errorId={on(false, 'auth.error.bioTooLong')}
      >
        {(ids) => <Textarea {...ids} dir="auto" value={values.bio} onChange={(e) => onValue('bio', e.target.value)} />}
      </Labelled>
      <Field
        label={t('profile.form.github')}
        hint={t('profile.form.githubHint')}
        dir="ltr"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        errorId={on(false, 'auth.error.github')}
        value={values.githubUsername}
        onValue={(value) => onValue('githubUsername', value)}
      />
      {omit.includes('website') ? null : (
        <Field
          label={t('profile.form.website')}
          dir="ltr"
          type="url"
          inputMode="url"
          autoComplete="url"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="https://"
          errorId={on(false, 'auth.error.website')}
          value={values.website}
          onValue={(value) => onValue('website', value)}
        />
      )}
    </>
  )
}
