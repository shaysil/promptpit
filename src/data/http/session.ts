// The auth session over /api/auth/* and GET /api/data/me. The session itself is an HttpOnly cookie; only the person's
// details are held here, in memory.
import type { QueryClient } from '@tanstack/react-query'
import { DATA_ROUTES, type SessionInfo } from '@shared/data-api.ts'
import { DataError } from '@shared/domain/errors.ts'
import type { SessionRepo } from '../repos'
import { clearOwed, forgetActivity, idleLapsed, oweSignOut, signOutOwed } from '../idle'
import { lastSignedInId, rememberSession } from '../session-hint'
import { writeUiPrefs } from '../ui-prefs'
import type { User } from '../types'
import type { Call } from './context'
import { STALE_MS, keys } from './keys'
import * as wire from './wire'

export interface HttpSession extends SessionRepo {
  /** The cached session whatever its age; loads only when nothing is known yet. */
  known(): Promise<SessionInfo | null>
  /** A 401 arrived: drop everything cached and tell subscribers. */
  expire(): void
  /** The next `current()` reads the server, however fresh the cache is (the socket said the session ended). */
  stale(): void
  /** Changes whenever the signed-in person does. */
  epoch(): number
  /** The session cookie was replaced (Act as, SPEC §6.11): nothing cached survives, and the new person is read. */
  switched(): Promise<SessionInfo>
  replaceUser(user: User): void
}

export function createSession(queryClient: QueryClient, data: Call, auth: Call): HttpSession {
  let value: SessionInfo | null | undefined
  let loadedAt = 0
  let epoch = 0
  let inflight: Promise<SessionInfo | null> | undefined
  const listeners = new Set<() => void>()
  const notify = () => {
    for (const listener of [...listeners]) listener()
  }

  const put = (info: SessionInfo | null) => {
    value = info
    loadedAt = Date.now()
    rememberSession(info)
    // Nobody signed in: the next sign-in starts a fresh idle count (src/data/idle.ts).
    if (!info) forgetActivity()
  }

  // The provider list is the server's setup, not a person's data, so it stays too.
  const kept: unknown[] = [keys.session[0], keys.socialProviders[0]]
  const clearData = () => queryClient.removeQueries({ predicate: (query) => !kept.includes(query.queryKey[0]) })

  /** The signed-in person changed (or went away): nothing cached for the previous one survives. */
  const reset = (info: SessionInfo | null) => {
    epoch += 1
    inflight = undefined
    put(info)
    clearData()
    // The chat dock's open chats are the previous person's (a device preference, RC-spec §3): nobody signed in keeps none.
    if (info === null) writeUiPrefs({ dock: undefined })
    queryClient.setQueryData(keys.session, info)
    notify()
  }

  const publish = (info: SessionInfo) => {
    put(info)
    queryClient.setQueryData(keys.session, info)
  }

  // The idle sign-out reached the server (this page load); until then every session read asks again.
  let endedOnServer = false
  let ending: Promise<void> | undefined
  const endOnServer = (): Promise<void> => {
    if (endedOnServer) return Promise.resolve()
    ending ??= auth('POST', '/api/auth/sign-out', wire.anything, {}).then(
      () => void (endedOnServer = true),
      () => {},
    ).finally(() => void (ending = undefined))
    return ending
  }

  const fetchSession = async (): Promise<SessionInfo | null> => {
    // A sign-out is owed (the app ended the session for idleness, and the request failed or never ran), or the last
    // activity is too old at this very start: no session is shown, and the server is asked to end it (src/data/idle.ts).
    // Before any read, so a cookie that is still valid is neither renewed nor shown.
    if (signOutOwed() || idleLapsed()) {
      oweSignOut(false)
      forgetActivity()
      endOnServer()
      if (value !== undefined && value !== null) reset(null)
      else put(null)
      return null
    }
    const started = epoch
    // get-session first: it is the call that extends the cookie's lifetime. On a device that last saw someone signed in,
    // /me goes out at the same time instead of after it (SPEC §10.2); its answer counts only when get-session agrees.
    // Settled at once, so a failure while get-session is still out is never left unhandled.
    const hinted = lastSignedInId()
    const meNow =
      hinted !== undefined
        ? data('GET', DATA_ROUTES.me(), wire.sessionInfo).then(
            (value) => ({ value }),
            (error: unknown) => ({ error }),
          )
        : undefined
    const signedIn = await auth('GET', '/api/auth/get-session', wire.authSession)
    let info: SessionInfo | null = null
    if (signedIn) {
      try {
        if (meNow) {
          const answer = await meNow
          if ('error' in answer) throw answer.error
          info = answer.value
        } else {
          info = await data('GET', DATA_ROUTES.me(), wire.sessionInfo)
        }
      } catch (error) {
        if (!(error instanceof DataError && error.code === 'unauthenticated')) throw error
      }
    }
    if (started !== epoch) return value ?? null
    // Reads that went out ahead of this answer (the first feed page) were made for the hinted person. If nobody, or
    // someone else, is signed in after all, what they cached is not this person's.
    if (value === undefined && hinted !== undefined && info?.user.id !== hinted) clearData()
    // A re-read can find that the cookie now belongs to someone else, or to nobody (another tab, an expiry).
    if (value !== undefined && value?.user.id !== info?.user.id) reset(info)
    else put(info)
    return info
  }

  const load = () => {
    if (inflight) return inflight
    const next: Promise<SessionInfo | null> = fetchSession().finally(() => {
      if (inflight === next) inflight = undefined
    })
    inflight = next
    return next
  }

  const enter = async (path: string, body: unknown): Promise<SessionInfo> => {
    // An owed sign-out reaches the server first, so it cannot land after (and end) the new session.
    if (signOutOwed()) await endOnServer()
    await auth('POST', path, wire.authResult, body)
    // A real sign-in: an old idle count or an owed sign-out must not end it.
    forgetActivity()
    clearOwed()
    return switched()
  }

  /** The cookie now belongs to someone (perhaps someone else): drop what is cached, then read who it is. */
  const switched = async (): Promise<SessionInfo> => {
    epoch += 1
    inflight = undefined
    value = undefined
    // Before /me: the cookie has already changed, even if /me then fails.
    clearData()
    const info = await data('GET', DATA_ROUTES.me(), wire.sessionInfo)
    reset(info)
    return info
  }

  const start = async (path: string, body: unknown): Promise<string> =>
    (await auth('POST', path, wire.socialStart, body)).url
  /** A provider sign-in or sign-up (a real sign-in: the idle count and an owed sign-out must not end it). Not Connect. */
  const startSignIn = async (path: string, body: unknown): Promise<string> => {
    if (signOutOwed()) await endOnServer()
    const url = await start(path, body)
    forgetActivity()
    clearOwed()
    return url
  }

  return {
    current: async () => (value !== undefined && Date.now() - loadedAt < STALE_MS ? value : load()),
    known: async () => (value !== undefined ? value : load()),
    signIn: (email, password) => enter('/api/auth/sign-in/email', { email, password }),
    signUp: ({ name, email, password, inviteCode }) =>
      enter('/api/auth/sign-up/email', { name, email, password, inviteCode }),
    async signOut() {
      await auth('POST', '/api/auth/sign-out', wire.anything, {})
      endedOnServer = true
      reset(null)
    },
    async changePassword(currentPassword, newPassword) {
      await auth('POST', '/api/auth/change-password', wire.anything, {
        currentPassword,
        newPassword,
        revokeOtherSessions: true,
      })
    },
    async completeOnboarding(patch) {
      const started = epoch
      const info = await data('POST', DATA_ROUTES.onboarding(), wire.sessionInfo, patch)
      // Signed out, or someone else signed in, while this was in flight: their state is left alone.
      if (started !== epoch) return info
      // The cookie turned out to be another person's: nothing cached for the previous one survives.
      if (value && value.user.id !== info.user.id) {
        reset(info)
        return info
      }
      publish(info)
      void queryClient.invalidateQueries({ queryKey: keys.users })
      void queryClient.invalidateQueries({ queryKey: keys.userAll })
      notify()
      return info
    },
    socialProviders: async () => (await auth('GET', '/api/auth/providers', wire.socialProviders)).providers,
    startSocial(provider, opts) {
      // By value: the types let an `undefined` code through, and that must not ask to create an account.
      const joining = opts.inviteCode !== undefined
      return startSignIn('/api/auth/sign-in/social', {
        provider,
        callbackURL: opts.next,
        errorCallbackURL: `${joining ? '/welcome/create' : '/welcome'}?next=${encodeURIComponent(opts.next)}`,
        ...(joining ? { requestSignUp: true, additionalData: { inviteCode: opts.inviteCode } } : {}),
      })
    },
    connectedProviders: async () =>
      (await auth('GET', '/api/auth/list-accounts', wire.linkedAccounts)).map((account) => account.providerId),
    startConnect: (provider) =>
      start('/api/auth/link-social', { provider, callbackURL: '/settings', errorCallbackURL: '/settings' }),
    subscribe(fn) {
      listeners.add(fn)
      return () => void listeners.delete(fn)
    },
    expire: () => reset(null),
    stale() {
      loadedAt = 0
    },
    epoch: () => epoch,
    switched,
    replaceUser(user) {
      if (value?.user.id === user.id) publish({ ...value, user })
    },
  }
}
