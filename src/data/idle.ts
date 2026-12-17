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
function write(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    // Storage blocked or full: the person stays signed in until the server's own limit.
  }
}

const lastActive = (): number | undefined => {
  const raw = read(ACTIVE_KEY)
  return raw === null ? undefined : Number(raw)
}

/** True after the app signed this device out for idleness, until someone signs in (Sign in shows the notice meanwhile). */
export const idleSignedOut = (): boolean => read(NOTICE_KEY) !== null
export const clearIdleNotice = (): void => write(NOTICE_KEY, null)
/** The session ended (any way): the next sign-in starts a fresh idle count. */
export const forgetActivity = (): void => write(ACTIVE_KEY, null)

export interface IdleHooks {
  /** Ends the session on the server and here (the usual sign-out, which closes the session's sockets). */
  signOut(): Promise<void>
  /** Drops the session here only: the server already ended it (another tab) or could not be reached. */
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

  const idleOut = () => {
    if (ending) return
    ending = true
    write(NOTICE_KEY, '1')
    forgetActivity()
    hooks.signOut().catch(() => hooks.expire())
  }
  const expired = () => isIdleExpired(now(), lastActive())
  const stamp = () => {
    wrote = now()
    write(ACTIVE_KEY, String(wrote))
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
    const last = lastActive()
    if (now() - kept >= SESSION_KEEP_ALIVE_MS && last !== undefined && now() - last < SESSION_KEEP_ALIVE_MS) {
      kept = now()
      hooks.keepAlive()
    }
  }
  const onVisible = () => {
    if (document.visibilityState === 'visible') check()
  }
  const onStorage = (event: StorageEvent) => {
    // Another tab signed this device out for idleness: its cookie is gone.
    if (event.key === NOTICE_KEY && event.newValue !== null && !ending) {
      ending = true
      hooks.expire()
    }
  }

  if (lastActive() === undefined) stamp()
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
