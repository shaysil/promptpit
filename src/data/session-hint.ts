// Whether this device was last used by a signed-in, onboarded member (SPEC §6.13). Only a flag, in localStorage
// 'pp.signedIn': no id, name or token. It lets the app shell open with no connection after a reload (the session itself
// can only be read online); with no flag, opening offline shows the "no connection" notice instead. Written by the
// session (src/data/http/session.ts) on every answer, and removed when the answer is "nobody" or "not onboarded".
const KEY = 'pp.signedIn'

export function rememberSession(info: { onboarded: boolean } | null): void {
  try {
    if (info?.onboarded) localStorage.setItem(KEY, '1')
    else localStorage.removeItem(KEY)
  } catch {
    // Storage blocked or full: opening offline shows the notice, as with no earlier visit.
  }
}

export function wasSignedIn(): boolean {
  try {
    return localStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}
