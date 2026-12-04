import { DataError } from '../errors'
import type { DataLayer } from '../repos'
import { readUiPrefs, writeUiPrefs } from '../ui-prefs'
import { createDataContext, type DataContext, type DataContextOptions } from './context'

/** Every method of `T` as a key, so a missing one is a compile error. */
type MethodKeys<T> = { [K in keyof T]-?: true }

/**
 * A repository whose methods all throw `not_found` until their task fills them in (M2.4 to M2.7).
 * Replace a stub with `createXRepo(ctx)` when implementing; `ctx` carries `db`, `now` and `rng`.
 */
function stubRepo<T extends object>(repo: string, methods: MethodKeys<T>, sync = false): T {
  const out: Record<string, unknown> = {}
  for (const method of Object.keys(methods)) {
    const fail = () => new DataError('not_found', `not implemented: ${repo}.${method}`)
    // Async repos reject (callers use await or .catch); the synchronous session repo throws.
    out[method] = sync
      ? () => {
          throw fail()
        }
      : () => Promise.reject(fail())
  }
  return out as T
}

function createRepos(ctx: DataContext): DataLayer {
  void ctx // Passed to each createXRepo(ctx) as M2.4 to M2.7 replace the stubs.
  return {
    session: stubRepo<DataLayer['session']>('session', {
      getCurrentUserId: true,
      setCurrentUserId: true,
      clear: true,
      isWelcomeDone: true,
      setWelcomeDone: true,
      subscribe: true,
    }, true),
    users: stubRepo<DataLayer['users']>('users', { get: true, getByHandle: true, list: true, update: true }),
    posts: stubRepo<DataLayer['posts']>('posts', {
      feed: true,
      byAuthor: true,
      get: true,
      create: true,
      update: true,
      remove: true,
      refreshRepoRef: true,
      usedModels: true,
    }),
    comments: stubRepo<DataLayer['comments']>('comments', { list: true, add: true, edit: true, remove: true }),
    likes: stubRepo<DataLayer['likes']>('likes', { toggle: true, hasLiked: true, likers: true }),
    friends: stubRepo<DataLayer['friends']>('friends', {
      state: true,
      send: true,
      cancel: true,
      accept: true,
      decline: true,
      unfriend: true,
      friendsOf: true,
      friendIds: true,
      incoming: true,
      suggestions: true,
    }),
    notifications: stubRepo<DataLayer['notifications']>('notifications', {
      list: true,
      unreadCount: true,
      markRead: true,
      markAllRead: true,
    }),
    media: stubRepo<DataLayer['media']>('media', { put: true, url: true, remove: true }),
    drafts: stubRepo<DataLayer['drafts']>('drafts', { get: true, save: true, clear: true }),
    prefs: {
      // Device-local and synchronous: delegate to ui-prefs.ts. The alert prefs are M2.7.
      getUi: readUiPrefs,
      setUi: writeUiPrefs,
      ...stubRepo<Pick<DataLayer['prefs'], 'getAlerts' | 'setAlerts'>>('prefs', {
        getAlerts: true,
        setAlerts: true,
      }),
    },
    demo: stubRepo<DataLayer['demo']>('demo', {
      ensureSeeded: true,
      reset: true,
      simulateActivity: true,
      storageEstimate: true,
      requestPersist: true,
    }),
  }
}

/** The Phase 1 data layer, backed by Dexie (SPEC §8.3). Phase 2 swaps this for a server-backed one. */
export function createDexieDataLayer(opts: DataContextOptions = {}): DataLayer {
  return createRepos(createDataContext(opts))
}
