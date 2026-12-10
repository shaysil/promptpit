import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { LIMITS, charCount, profilePatchSchema, useData, type User } from '@/data'
import type { AuthErrorKey } from '@/features/auth-ui/auth-error'
import { Field, FormError, Labelled, useFieldErrors } from '@/features/auth-ui/form'
import { useSubmit } from '@/features/auth-ui/useSubmit'

/** The message for the first thing the schema refuses. A reserved handle reads as taken. */
function problemWith(issue: { path: PropertyKey[]; message: string; code: string }): AuthErrorKey {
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

/**
 * Name, handle, bio, GitHub username and website of your own profile (SPEC §6.9, §6.11). Saves what changed through
 * `users.update`, which also updates the header, the nav avatar and every cached copy of you. The server's
 * `handle_taken` reads "That handle is taken. Try another."
 */
export function ProfileEditForm({ user }: { user: User }) {
  const { t } = useTranslation()
  const { users } = useData()
  const [name, setName] = useState(user.displayName)
  const [handle, setHandle] = useState(user.handle)
  const [bio, setBio] = useState(user.bio ?? '')
  const [githubUsername, setGithubUsername] = useState(user.githubUsername ?? '')
  const [website, setWebsite] = useState(user.website ?? '')
  const [saved, setSaved] = useState(false)
  const was = {
    displayName: user.displayName,
    handle: user.handle,
    bio: user.bio ?? '',
    githubUsername: user.githubUsername ?? '',
    website: user.website ?? '',
  }
  /** Only the fields that differ from the profile: one that was already odd and is left alone is not checked again. */
  const changes = () =>
    Object.fromEntries(
      Object.entries({ displayName: name, handle, bio, githubUsername, website }).filter(
        ([key, value]) => value !== was[key as keyof typeof was],
      ),
    )

  const { onSubmit, pending, error, clear } = useSubmit(
    () => {
      const issue = profilePatchSchema.safeParse(changes()).error?.issues[0]
      return issue ? problemWith(issue) : undefined
    },
    async () => {
      // As the schema reads them (trimmed, handle lowercased): what is the same as the profile is not sent.
      const wanted = profilePatchSchema.parse(changes())
      const patch = Object.fromEntries(
        Object.entries(wanted).filter(([key, value]) => was[key as keyof typeof was] !== value),
      )
      const saved = Object.keys(patch).length > 0 ? await users.update(user.id, patch) : user
      // The fields show what was kept, not what was typed ("Maya " is "maya").
      setName(saved.displayName)
      setHandle(saved.handle)
      setBio(saved.bio ?? '')
      setGithubUsername(saved.githubUsername ?? '')
      setWebsite(saved.website ?? '')
      setSaved(true)
    },
    { staysOnPage: true },
  )
  // Typing again takes back both the "saved" and the message about the last try.
  const edited =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      setSaved(false)
      clear()
      set(value)
    }
  const { errorId, on } = useFieldErrors(error)

  return (
    <form noValidate onSubmit={(event) => void onSubmit(event)} className="flex flex-col gap-4">
      <Field
        label={t('profile.form.name')}
        autoComplete="name"
        errorId={on(false, 'auth.error.nameMissing', 'auth.error.nameTooLong')}
        value={name}
        onValue={edited(setName)}
      />
      <Field
        label={t('profile.form.handle')}
        hint={t('profile.form.handleHint')}
        dir="ltr"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        errorId={on(false, 'auth.error.handleInvalid', 'auth.error.handleTaken')}
        value={handle}
        onValue={edited(setHandle)}
      />
      <Labelled
        label={t('profile.form.bio')}
        hint={
          <span className={charCount(bio.trim()) > LIMITS.bio ? 'text-danger' : undefined}>
            {t('profile.form.bioCount', { used: charCount(bio.trim()), max: LIMITS.bio })}
          </span>
        }
        errorId={on(false, 'auth.error.bioTooLong')}
      >
        {(ids) => <Textarea {...ids} dir="auto" value={bio} onChange={(e) => edited(setBio)(e.target.value)} />}
      </Labelled>
      <Field
        label={t('profile.form.github')}
        hint={t('profile.form.githubHint')}
        dir="ltr"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        errorId={on(false, 'auth.error.github')}
        value={githubUsername}
        onValue={edited(setGithubUsername)}
      />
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
        value={website}
        onValue={edited(setWebsite)}
      />
      <FormError id={errorId} message={error} />
      <div className="flex flex-wrap items-center gap-3">
        {/* Held with `aria-disabled`, so the focus stays on it while the request runs. */}
        <Button
          type="submit"
          disabled={pending}
          focusableWhenDisabled
          className="aria-disabled:opacity-50 aria-disabled:hover:bg-brand"
        >
          {t('common.save')}
        </Button>
        <div role="status" className="text-meta text-success empty:hidden">
          {saved ? t('profile.form.saved') : null}
        </div>
      </div>
    </form>
  )
}
