// Sign out after 1 hour without activity (SPEC §6.1 "Sessions", AU.1). The last activity time lives in localStorage
// ('pp.lastActive'), so every tab of the app shares it: activity in any tab keeps all of them signed in. Only a person's
// own input counts (pointer, key, touch, wheel, scroll). Polling, the socket and query refetches never do, and a tab that
// becomes visible again only runs the check. The check also runs on a timer, at focus and at start, so an app reopened
// after 3 hours is signed out and not shown the feed. Typed drafts stay on the device (they are not session state).
import { SESSION_KEEP_ALIVE_MS, isIdleExpired } from '@shared/rules/session.ts'

const ACTIVE_KEY = 'pp.lastActive'
const NOTICE_KEY = 'pp.idleOut'
/** Activity is written at most this often (per tab). */
const WRITE_EVERY_MS = 60_000
const CHECK_EVERY_MS = 60_000
const EVENTS = ['pointerdown', 'keydown', 'touchstart', 'wheel', 'scroll'] as const

function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
/** False when storage refused the write (blocked or full). */
function write(key: string, value: string | null): boolean {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
    return true
  } catch {
    return false
  }
}
/** True when reading storage throws (blocked). */
function readBlocked(): boolean {
  try {
    localStorage.getItem(ACTIVE_KEY)
    return false
  } catch {
    return true
  }
}

const lastActive = (): number | undefined => {
  const raw = read(ACTIVE_KEY)
  if (raw === null) return undefined
  const n = Number(raw)
  return Number.isFinite(n) ? n : undefined
}

/** The notice (and the plain /welcome) is for a sign-out this recent; a flag from yesterday is not news. */
const NOTICE_WINDOW_MS = 10 * 60_000

/**
 * "A sign-out is owed": the app decided to end the session for idleness, and the server may not know yet (the request
 * failed or never left). Holds the time of the decision. It stays until a real sign-in (`clearOwed`, called by the
 * session layer's sign-in and provider start), so a reload cannot bring the person back in on a cookie that is still
 * valid: the session layer ends it again the next time it reads the session.
 */
export const signOutOwed = (): boolean => read(NOTICE_KEY) !== null
/** True for the first minutes after an idle sign-out: Sign in shows the notice, and the guard sends no `next`. */
export function idleSignedOut(now: number = Date.now()): boolean {
  const raw = read(NOTICE_KEY)
  if (raw === null) return false
  const at = Number(raw)
  return Number.isFinite(at) && now - at >= 0 && now - at < NOTICE_WINDOW_MS
}
/** Records the decision (keeps an earlier time unless `fresh`). */
export const oweSignOut = (fresh = true, now: number = Date.now()): void => {
  if (fresh || read(NOTICE_KEY) === null) write(NOTICE_KEY, String(now))
}
export const clearOwed = (): void => void write(NOTICE_KEY, null)
/** The session ended (any way): the next sign-in starts a fresh idle count. */
export const forgetActivity = (): void => void write(ACTIVE_KEY, null)
/** At start: the last activity is too old, so no session may be shown (the session layer ends it before any read). */
export const idleLapsed = (now: number = Date.now()): boolean => isIdleExpired(now, lastActive())

export interface IdleHooks {
  /** Ends the session on the server (the usual sign-out, which closes the session's sockets and drops it here). */
  signOut(): Promise<void>
  /** Drops the session here without a request. Called first, so the feed goes at once; the server call follows. */
  expire(): void
  /** Reads the session from the server so its cookie and expiry slide while the person is active. */
  keepAlive(): void
  now?: () => number
}

/** Starts watching while someone is signed in; the returned function stops it. */
export function startIdleWatch(hooks: IdleHooks): () => void {
  const now = hooks.now ?? Date.now
  let wrote = 0
  let kept = now()
  let ending = false
  // The tab's own count is used only when storage does not work (blocked, or refusing writes). With working storage the
  // shared key is the truth: a missing key (another tab signed out or connected a provider) never counts this tab's old time.
  let own: number | undefined
  let writeFailed = false
  const last = (): number | undefined => {
    const shared = lastActive()
    if (!writeFailed && !readBlocked()) return shared
    return shared === undefined ? own : own === undefined ? shared : Math.max(shared, own)
  }

  const idleOut = () => {
    if (ending) return
    ending = true
    // The marker first (it outlives a failed request), then the screen, then the server.
    oweSignOut(true, now())
    forgetActivity()
    hooks.expire()
    hooks.signOut().catch(() => {})
  }
  const expired = () => isIdleExpired(now(), last())
  const stamp = () => {
    wrote = now()
    own = wrote
    if (!write(ACTIVE_KEY, String(wrote))) writeFailed = true
  }

  const onActivity = () => {
    if (ending || now() - wrote < WRITE_EVERY_MS) return
    // A person back after a long sleep: the check comes first, so the first click does not revive a lapsed session.
    if (expired()) idleOut()
    else stamp()
  }
  const check = () => {
    if (ending) return
    if (expired()) return idleOut()
    const seen = last()
    if (now() - kept >= SESSION_KEEP_ALIVE_MS && seen !== undefined && now() - seen < SESSION_KEEP_ALIVE_MS) {
      kept = now()
      hooks.keepAlive()
    }
  }
  const onVisible = () => {
    if (document.visibilityState === 'visible') check()
  }
  const onStorage = (event: StorageEvent) => {
    // Another tab signed this device out for idleness: its cookie is going.
    if (event.key === NOTICE_KEY && event.newValue !== null && !ending) {
      ending = true
      hooks.expire()
    }
  }

  if (last() === undefined) stamp()
  else check()
  const options = { capture: true, passive: true } as const
  for (const name of EVENTS) window.addEventListener(name, onActivity, options)
  window.addEventListener('focus', check)
  window.addEventListener('storage', onStorage)
  document.addEventListener('visibilitychange', onVisible)
  const timer = setInterval(check, CHECK_EVERY_MS)
  return () => {
    clearInterval(timer)
    for (const name of EVENTS) window.removeEventListener(name, onActivity, options)
    window.removeEventListener('focus', check)
    window.removeEventListener('storage', onStorage)
    document.removeEventListener('visibilitychange', onVisible)
  }
}
