/**
 * The message for the `?error=` a provider sign-in comes back with (SPEC §6.2). Anyone can edit the address, so the
 * code only ever picks one of these keys and is never shown. A switch, so a code like `__proto__` finds nothing.
 */
export function socialErrorKey(code: string) {
  switch (code) {
    case 'access_denied':
      return 'auth.social.cancelled' as const
    case 'signup_disabled':
      return 'auth.social.noAccount' as const
    case 'account_not_linked':
      return 'auth.social.accountExists' as const
    case 'email_not_found':
    case 'email_not_verified':
      return 'auth.social.noEmail' as const
    case 'BAD_INVITE':
      return 'auth.error.badInvite' as const
    case 'BANNED_USER':
    case 'banned':
      return 'auth.error.blocked' as const
    case 'account_already_linked_to_different_user':
      return 'auth.social.alreadyUsed' as const
    default:
      return 'auth.social.failed' as const
  }
}
