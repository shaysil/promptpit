export type DataErrorCode =
  | 'not_found'
  | 'forbidden'
  | 'invalid'
  | 'conflict'
  | 'quota'
  | 'unauthenticated'
  | 'rate_limited'
  | 'offline'
  | 'server'

/** A finer cause the UI can show a specific message for, on top of the coarse `code`. */
export type DataErrorReason =
  | 'bad_credentials'
  | 'bad_invite'
  | 'email_taken'
  | 'weak_password'
  | 'blocked'
  | 'handle_taken'
  | 'bad_origin'
  | 'timeout'
  // Images (IM.9): the person's 40 MB or the shared caps, uploads switched off or full, an upload that failed its checks.
  | 'quota_exceeded'
  | 'uploads_paused'
  | 'media_invalid'
  // The browser's own POST to the bucket failed (IM.14): refused by the bucket, a network error, a timeout.
  | 'upload_failed'
  // Chat (RC.4): who may message whom and what the group and the edit window allow.
  | 'not_friends'
  | 'not_member'
  | 'edit_window'
  | 'group_full'
  | 'already_member'
  // The code market (MK.3): the author's own listing, a post that cannot be listed, a listed post edited out of eligibility, a template-only category.
  | 'own_listing'
  | 'not_listable'
  | 'listed'
  | 'template_only'
  // The listing write limit (10 in 10 minutes) and a PUT that found its post edited to another repository meanwhile.
  | 'listing_rate'
  | 'post_changed'

/** The one error type the data layer throws. The UI maps `code` (and `reason`) to an i18n message. */
export class DataError extends Error {
  code: DataErrorCode
  reason?: DataErrorReason

  constructor(code: DataErrorCode, message?: string, reason?: DataErrorReason) {
    super(message ?? code)
    // Keep `instanceof DataError` working when transpiled to older targets.
    Object.setPrototypeOf(this, new.target.prototype)
    this.name = 'DataError'
    this.code = code
    if (reason !== undefined) this.reason = reason
  }
}
