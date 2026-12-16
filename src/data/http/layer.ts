// The HTTP implementation of the data layer (SPEC §8.3).
import type { QueryClient } from '@tanstack/react-query'
import type { z } from 'zod'
import type { DataLayer } from '../repos'
import { createAdmin } from './admin'
import { createLazyChat } from './chat-lazy'
import { request, type Method } from './client'
import { createComments } from './comments'
import { createContext } from './context'
import { createDemo, createDisabledDemo } from './demo'
import { createDevice } from './device'
import { createDrafts } from './drafts'
import { createFriends } from './friends'
import { createLikes } from './likes'
import { createMarket } from './market'
import { createMedia, mediaExists } from './media'
import { createNotifications } from './notifications'
import { createPosts } from './posts'
import { createPresence } from './presence'
import { createPrefs } from './prefs'
import { createSession, type HttpSession } from './session'
import { createUsers } from './users'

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
    media: createMedia(ctx, opts.uploadRetryMs === undefined ? {} : { retryMs: opts.uploadRetryMs }),
    market: createMarket(ctx),
    prefs: createPrefs(ctx),
    admin: createAdmin(ctx),
    // A static `import.meta.env.DEV`, so a production build drops createDemo and the dev paths with it.
    demo: import.meta.env.DEV ? createDemo(ctx, opts.demoEnabled ?? true) : createDisabledDemo(),
    device: createDevice(),
  }
}
