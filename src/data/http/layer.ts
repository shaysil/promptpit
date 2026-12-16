// The HTTP implementation of the data layer (SPEC §8.3).
import type { QueryClient } from '@tanstack/react-query'
import type { z } from 'zod'
import type { DataLayer } from '../repos'
import { createLazyChat } from './chat-lazy'
import { request, type Method } from './client'
import { createComments } from './comments'
import { createContext } from './context'
import { createDemo, createDisabledDemo } from './demo'
import { createDevice } from './device'
import { createDrafts } from './drafts'
import { createFriends } from './friends'
import { createLikes } from './likes'
import { createLazyRepo } from './lazy-repo'
import { mediaExists } from './media-exists'
import { createNotifications } from './notifications'
import { createPosts } from './posts'
import { createPresence } from './presence'
import { createPrefs } from './prefs'
import { createSession, type HttpSession } from './session'
import { createUsers } from './users'
import { DATA_ROUTES } from '@shared/data-api.ts'

export function createHttpDataLayer(opts: {
  queryClient: QueryClient
  fetch?: typeof fetch
  /** Dev builds only; defaults to on there. A production build never has the demo tools (SPEC §6.11). */
  demoEnabled?: boolean
  /** Tests: the pause before `complete` is tried again, in ms. */
  uploadRetryMs?: number
}): DataLayer {
  const { queryClient } = opts
  const send =
    (envelope: boolean) =>
    <T>(method: Method, path: string, schema: z.ZodType<T>, body?: unknown): Promise<T> =>
      request(method, path, {
        schema,
        body,
        envelope,
        ...(opts.fetch ? { fetch: opts.fetch } : {}),
        onUnauthorized: () => session.expire(),
      })

  const data = send(true)
  const session: HttpSession = createSession(queryClient, data, send(false))
  const ctx = createContext(queryClient, session, data)
  const drafts = createDrafts({ exists: mediaExists(opts.fetch) })

  return {
    session,
    users: createUsers(ctx),
    posts: createPosts(ctx, opts.fetch),
    comments: createComments(ctx),
    likes: createLikes(ctx),
    friends: createFriends(ctx),
    notifications: createNotifications(ctx),
    drafts,
    chat: createLazyChat(ctx, { drafts }),
    presence: createPresence(ctx),
    // The upload, the market and the admin tools load at their first call (SPEC §10.2), not with the first feed page.
    media: createLazyRepo(
      () => import('./media').then((m) => m.createMedia(ctx, opts.uploadRetryMs === undefined ? {} : { retryMs: opts.uploadRetryMs })),
      { process: true, upload: true, remove: true, usage: true, cohort: true },
      { urlFor: (mediaId, variant) => DATA_ROUTES.media(mediaId, variant) },
      session.epoch,
    ),
    market: createLazyRepo(
      () => import('./market').then((m) => m.createMarket(ctx)),
      {
        search: true,
        listing: true,
        putListing: true,
        unlist: true,
        setSaved: true,
        rate: true,
        unrate: true,
        ratings: true,
        removeRating: true,
        recordUse: true,
        tags: true,
        popular: true,
      },
      {},
      session.epoch,
    ),
    prefs: createPrefs(ctx),
    admin: createLazyRepo(
      () => import('./admin').then((m) => m.createAdmin(ctx)),
      { accounts: true, setPassword: true, setBlocked: true },
      {},
      session.epoch,
    ),
    // A static `import.meta.env.DEV`, so a production build drops createDemo and the dev paths with it.
    demo: import.meta.env.DEV ? createDemo(ctx, opts.demoEnabled ?? true) : createDisabledDemo(),
    device: createDevice(),
  }
}
