// Who last used this device as a signed-in, onboarded member (SPEC §6.13): only their opaque user id, in localStorage
// 'pp.signedIn'; no name, email or token. With no connection the session cannot be read, so after a reload this lets
// the app shell open and the composer find that member's draft (drafts are kept per user id, src/data/http/drafts.ts);
// nothing more is shown, and every write is still refused offline. With no hint, opening offline shows the
// "no connection" notice. Written by the session (src/data/http/session.ts) on every answer, and removed when the
// answer is "nobody" (sign-out, a 401 / expiry) or an account that is not onboarded.
import { idleLapsed, signOutOwed } from './idle'

const KEY = 'pp.signedIn'
/** A user id is a short opaque token (a ULID, or a seed id). */
const ID = /^[A-Za-z0-9_-]{1,64}$/

export function rememberSession(info: { user: { id: string }; onboarded: boolean } | null): void {
  try {
    if (info?.onboarded) localStorage.setItem(KEY, info.user.id)
    else localStorage.removeItem(KEY)
  } catch {
    // Storage blocked or full: opening offline shows the notice, as with no earlier visit.
  }
}

/** The id of the member who last used this device, if they were signed in and onboarded then. */
export function lastSignedInId(): string | undefined {
  // A device whose idle time ran out, or that owes a sign-out, shows no one (src/data/idle.ts).
  if (signOutOwed() || idleLapsed()) return undefined
  try {
    const id = localStorage.getItem(KEY)
    return id && ID.test(id) ? id : undefined
  } catch {
    return undefined
  }
}

export function wasSignedIn(): boolean {
  return lastSignedInId() !== undefined
}
