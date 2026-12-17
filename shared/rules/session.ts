// How long a session lives (SPEC §6.1 "Sessions", owner request 2026-12-17). Two limits:
// the server forgets a session nobody used for a day, and the app signs a person out after one hour without activity.

const HOUR_MS = 60 * 60 * 1000

/** A session not used for this long expires on the server, even if the device is gone (Better Auth `session.expiresIn`). */
export const SESSION_MAX_IDLE_MS = 24 * HOUR_MS
/** A session read after this long since its last refresh gets a new expiry (Better Auth `session.updateAge`): the limit slides. */
export const SESSION_REFRESH_MS = HOUR_MS
/** The app signs the person out after this long with no activity (pointer, key, touch, wheel, scroll). */
export const APP_IDLE_SIGN_OUT_MS = HOUR_MS
/** While the person is active, the session is read again this often so its cookie and expiry slide (half of `SESSION_REFRESH_MS`). */
export const SESSION_KEEP_ALIVE_MS = SESSION_REFRESH_MS / 2

/**
 * True when the last activity is `APP_IDLE_SIGN_OUT_MS` or more in the past. A missing, invalid or future time (a clock
 * that moved back) is not idleness: the caller treats it as "active now".
 */
export function isIdleExpired(now: number, lastActivity: number | undefined, limit: number = APP_IDLE_SIGN_OUT_MS): boolean {
  if (lastActivity === undefined || !Number.isFinite(lastActivity) || lastActivity > now) return false
  return now - lastActivity >= limit
}
