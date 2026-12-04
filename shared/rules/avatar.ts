// Avatars are never uploaded (SPEC §6.9): the GitHub avatar when a username is set, else initials.
import { GITHUB_LOGIN } from '../domain/limits.ts'
import type { User } from '../domain/types.ts'

/** The GitHub avatar URL, or `undefined` (show initials) when the username is unset, '' or not a valid login. */
export function avatarSrc(user: Pick<User, 'githubUsername'>): string | undefined {
  const login = user.githubUsername
  if (!login || !GITHUB_LOGIN.test(login)) return undefined
  return `https://github.com/${login}.png?size=192`
}
