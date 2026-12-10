import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { profilePatchSchema, useData, type User } from '@/data'
import { FormError, useFieldErrors } from '@/features/auth-ui/form'
import { useSubmit } from '@/features/auth-ui/useSubmit'
import { ProfileFields, profileProblem, type ProfileValues } from './ProfileFields'

/**
 * Name, handle, bio, GitHub username and website of your own profile (SPEC §6.9, §6.11). Saves what changed through
 * `users.update`, which also updates the header, the nav avatar and every cached copy of you. The server's
 * `handle_taken` reads "That handle is taken. Try another."
 */
export function ProfileEditForm({ user }: { user: User }) {
  const { t } = useTranslation()
  const { users } = useData()
  const was: ProfileValues = {
    displayName: user.displayName,
    handle: user.handle,
    bio: user.bio ?? '',
    githubUsername: user.githubUsername ?? '',
    website: user.website ?? '',
  }
  const [values, setValues] = useState(was)
  const [saved, setSaved] = useState(false)
  /** Only the fields that differ from the profile: one that was already odd and is left alone is not checked again. */
  const changes = () =>
    Object.fromEntries(Object.entries(values).filter(([key, value]) => value !== was[key as keyof ProfileValues]))

  const { onSubmit, pending, error, clear } = useSubmit(
    () => {
      const issue = profilePatchSchema.safeParse(changes()).error?.issues[0]
      return issue ? profileProblem(issue) : undefined
    },
    async () => {
      // As the schema reads them (trimmed, handle lowercased): what is the same as the profile is not sent.
      const wanted = profilePatchSchema.parse(changes())
      const patch = Object.fromEntries(
        Object.entries(wanted).filter(([key, value]) => was[key as keyof typeof was] !== value),
      )
      const saved = Object.keys(patch).length > 0 ? await users.update(user.id, patch) : user
      // The fields show what was kept, not what was typed ("Maya " is "maya").
      setValues({
        displayName: saved.displayName,
        handle: saved.handle,
        bio: saved.bio ?? '',
        githubUsername: saved.githubUsername ?? '',
        website: saved.website ?? '',
      })
      setSaved(true)
    },
    { staysOnPage: true },
  )
  // Typing again takes back both the "saved" and the message about the last try.
  const edited = (key: keyof ProfileValues, value: string) => {
    setSaved(false)
    clear()
    setValues((current) => ({ ...current, [key]: value }))
  }
  const { errorId, on } = useFieldErrors(error)

  return (
    <form noValidate onSubmit={(event) => void onSubmit(event)} className="flex flex-col gap-4">
      <ProfileFields values={values} onValue={edited} on={on} />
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
