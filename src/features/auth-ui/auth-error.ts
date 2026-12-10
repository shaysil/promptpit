import { DataError } from '@/data'
import type { socialErrorKey } from './social-error'

/** The message for a failed sign-in, sign-up, onboarding or sign-out (SPEC §6.2). */
export function authErrorKey(error: unknown) {
  if (!(error instanceof DataError)) return 'common.actionFailed' as const
  switch (error.reason) {
    case 'bad_credentials':
      return 'auth.error.badCredentials' as const
    case 'bad_invite':
      return 'auth.error.badInvite' as const
    case 'email_taken':
      return 'auth.error.emailTaken' as const
    case 'weak_password':
      return 'auth.error.weakPassword' as const
    case 'handle_taken':
      return 'auth.error.handleTaken' as const
    case 'blocked':
      return 'auth.error.blocked' as const
  }
  if (error.code === 'rate_limited') return 'auth.error.rateLimited' as const
  if (error.code === 'offline') return 'auth.error.offline' as const
  return 'common.actionFailed' as const
}

export type AuthErrorKey =
  | ReturnType<typeof authErrorKey>
  | ReturnType<typeof socialErrorKey>
  // Input that is not worth sending.
  | 'auth.error.missing'
  | 'auth.error.inviteMissing'
  | 'auth.error.email'
  | 'auth.error.passwordTooLong'
  | 'auth.error.nameTooLong'
  | 'auth.error.nameMissing'
  | 'auth.error.website'
  | 'auth.error.handleInvalid'
  | 'auth.error.bioTooLong'
  | 'auth.error.github'
