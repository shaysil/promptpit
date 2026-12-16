// msw for data-layer tests: a server that records every request, and fixtures in the wire shapes of shared/data-api.ts.
import { HttpResponse, ws, type JsonBodyType } from 'msw'
import { http } from 'msw/http'
import { setupServer } from 'msw/node'
import { CHAT_ROUTES } from '@shared/chat-api.ts'
import { DATA_ROUTES } from '@shared/data-api.ts'
import type { Comment, Post, User } from '@shared/domain/types.ts'

export const server = setupServer()

export interface Seen {
  method: string
  /** Path and query, as sent. */
  path: string
  body: unknown
}

export const ME: User = { id: 'me', handle: 'maya', displayName: 'Maya', role: 'member', locale: 'en', createdAt: '2026-01-01T00:00:00.000Z' }
export const OTHER: User = { ...ME, id: 'u2', handle: 'omar', displayName: 'Omar' }
export const INFO = { user: ME, email: 'maya@example.test', onboarded: true }
export const post = (id: string, extra: Partial<Post> = {}): Post =>
  ({
    id,
    authorId: 'me',
    type: 'text',
    caption: id,
    createdAt: '2026-01-02T00:00:00.000Z',
    likeCount: 0,
    commentCount: 0,
    ...extra,
  }) as Post
export const COMMENT: Comment = { id: 'c1', postId: 'p1', authorId: 'me', body: 'Nice', createdAt: '2026-01-03T00:00:00.000Z' }
export const page = (items: Post[], extra: Record<string, unknown> = {}) => ({
  items,
  hasMore: false,
  nextCursor: null,
  likedIds: [],
  latestComments: {},
  latestLiker: {},
  authors: {},
  ...extra,
})

export const data = (value: JsonBodyType, status = 200) => HttpResponse.json({ data: value }, { status })
export const empty = () => new HttpResponse(null, { status: 204 })
export const failure = (status: number, code: string, reason?: string) =>
  HttpResponse.json({ error: { code, message: code, ...(reason ? { reason } : {}) } }, { status })

/** The signed-in session (get-session and /me), put behind whatever a test adds. */
/** The live socket (RC.11) opens once someone is signed in; in a test it connects to nothing and says nothing. */
export const quietSocket = () => ws.link('*/api/ws').addEventListener('connection', () => {})

export const sessionHandlers = () => [
  quietSocket(),
  http.get('*/api/auth/get-session', () => HttpResponse.json({ user: { id: 'me' }, session: { expiresAt: null } })),
  http.get('*/api/data/me', () => data(INFO as unknown as JsonBodyType)),
  // The Messages badge in the shell reads this; a test that needs a count answers it first.
  http.get(`*${CHAT_ROUTES.unread()}`, () => data({ count: 0 })),
]

/**
 * Defaults for the presence dots (on People cards and the profile) and "Show when I'm online": nobody is online. Not part
 * of `sessionHandlers`: the first handler that matches wins, so a default there would shadow a test's own answer that
 * comes after it. Put these after the test's own handlers, or pass them to `server.use` first.
 */
export const presenceDefaults = () => [
  http.get(`*${CHAT_ROUTES.presence()}`, () => data({ online: [] })),
  http.get(`*${CHAT_ROUTES.privacyPrefs()}`, () => data({ showOnline: true })),
]

/**
 * The GitHub repo route (M6.5) for any repo the screens' tests post: GitHub's answer has no description, and a live
 * site only for the `owner/name` keys of `live`. The cards' background refresh (`PUT /posts/:id/repo`) is answered as
 * the server does, 200 `{ data: post }`: a link post whose repo has GitHub's facts as a fresh snapshot (the client
 * takes only its `repo`). (src/mocks/handlers.ts serves the seed fixtures.)
 */
export const githubHandlers = (live: Record<string, string> = {}) => [
  http.get(`*${new URL(DATA_ROUTES.githubRepo('o', 'r'), 'http://localhost').pathname}`, ({ request }) => {
    const query = new URL(request.url).searchParams
    const owner = query.get('owner') ?? ''
    const name = query.get('repo') ?? ''
    return data({
      owner,
      name,
      fullName: `${owner}/${name}`,
      url: `https://github.com/${owner}/${name}`,
      description: null,
      language: null,
      stars: 0,
      pushedAt: '2026-01-01T00:00:00Z',
      defaultBranch: 'main',
      homepage: null,
      hasPages: false,
      live: live[`${owner}/${name}`] ? { url: live[`${owner}/${name}`], source: 'homepage' } : null,
    })
  }),
  http.put('*/api/data/posts/:id/repo', async ({ params, request }) => {
    const { owner, name, url } = (await request.json()) as { owner: string; name: string; url: string }
    const liveUrl = live[`${owner}/${name}`]
    const snapshot = { stars: 0, pushedAt: '2026-01-01T00:00:00Z', defaultBranch: 'main', fetchedAt: new Date().toISOString() }
    const repo = { owner, name, url, ...(liveUrl ? { liveUrl, liveUrlSource: 'homepage' as const } : {}), snapshot }
    return data(post(String(params.id), { type: 'link', url, repo } as Partial<Post>) as unknown as JsonBodyType)
  }),
]

/** Records every request the server receives. Returns the live list. */
export function record(): Seen[] {
  const seen: Seen[] = []
  server.events.on('request:start', async ({ request }) => {
    const url = new URL(request.url)
    const entry: Seen = { method: request.method, path: url.pathname + url.search, body: undefined }
    seen.push(entry)
    const text = await request.clone().text()
    if (text) entry.body = JSON.parse(text)
  })
  return seen
}

/** The session routes' paths, for tests of the screens: nothing outside src/data/ spells out a data or auth route. */
export const PATHS = {
  session: '/api/auth/get-session',
  signIn: '/api/auth/sign-in/email',
  signUp: '/api/auth/sign-up/email',
  signOut: '/api/auth/sign-out',
  providers: '/api/auth/providers',
  socialStart: '/api/auth/sign-in/social',
  connectedProviders: '/api/auth/list-accounts',
  connectStart: '/api/auth/link-social',
  adminAccounts: '/api/data/admin/accounts',
  mediaUsage: '/api/data/media/usage',
  mediaCohort: '/api/data/media/cohort',
  /** One media object: HEAD answers 302 when the server still has it, 404 when it is gone. */
  mediaOne: '/api/data/media/:id',
  adminPassword: '/api/data/admin/accounts/:userId/password',
  adminBlock: '/api/data/admin/accounts/:userId/block',
  adminUnblock: '/api/data/admin/accounts/:userId/unblock',
  /** Any conversation, its messages and its read mark (RC.19: tests that serve several conversations by id). */
  chatConversation: '/api/data/conversations/:id',
  chatMessages: '/api/data/conversations/:id/messages',
  chatRead: '/api/data/conversations/:id/read',
  me: '/api/data/me',
  alertPrefs: '/api/data/prefs/alerts',
  changePassword: '/api/auth/change-password',
  onboarding: '/api/data/me/onboarding',
  users: '/api/data/users',
  user: '/api/data/users/:id',
  userFriends: '/api/data/users/:id/friends',
  userPostCounts: '/api/data/users/:id/post-counts',
  friendSuggestions: '/api/data/friends/suggestions',
  incoming: '/api/data/friends/incoming',
  friendRequests: '/api/data/friends/requests',
  friendState: '/api/data/friends/state/:otherId',
  friendRequestTo: '/api/data/friends/requests/to/:toId',
  friendAccept: '/api/data/friends/requests/:id/accept',
  friendDecline: '/api/data/friends/requests/:id/decline',
  friend: '/api/data/friends/:otherId',
  userByHandle: '/api/data/users/by-handle/:handle',
  userPosts: '/api/data/users/:id/posts',
  feed: '/api/data/feed',
  posts: '/api/data/posts',
  linkPreview: '/api/data/link-preview',
  models: '/api/data/models',
  postLike: '/api/data/posts/:id/like',
  post: '/api/data/posts/:id',
  postComments: '/api/data/posts/:id/comments',
  comment: '/api/data/comments/:id',
  unread: '/api/data/notifications/unread-count',
  notifications: '/api/data/notifications',
  notificationRead: '/api/data/notifications/:id/read',
  notificationsReadAll: '/api/data/notifications/read-all',
  // The code market (MK.8).
  market: '/api/data/market',
  marketTags: '/api/data/market/tags',
  marketPopular: '/api/data/market/popular',
  postListing: '/api/data/posts/:id/listing',
  listing: '/api/data/listings/:id',
  listingSave: '/api/data/listings/:id/save',
  listingRating: '/api/data/listings/:id/rating',
  listingRatings: '/api/data/listings/:id/ratings',
  listingRatingOf: '/api/data/listings/:id/ratings/:userId',
  listingUse: '/api/data/listings/:id/use',
} as const

/** A server with one person's session that signing in, up and out and onboarding really change. */
export function fakeAuth() {
  let current: typeof INFO | null = INFO
  const signedIn = (info: typeof INFO) => {
    current = info
    return HttpResponse.json({ user: { id: info.user.id } })
  }
  return {
    set: (info: typeof INFO | null) => void (current = info),
    handlers: [
      http.get(`*${PATHS.session}`, () =>
        HttpResponse.json(current ? { user: { id: current.user.id }, session: { expiresAt: null } } : null),
      ),
      http.get(`*${PATHS.me}`, () => (current ? data(current as never) : failure(401, 'unauthenticated'))),
      // No provider is set up unless a test says so.
      http.get(`*${PATHS.providers}`, () => HttpResponse.json({ providers: [] })),
      http.post(`*${PATHS.signIn}`, () => signedIn(INFO)),
      http.post(`*${PATHS.signUp}`, () => signedIn({ ...INFO, onboarded: false })),
      http.post(`*${PATHS.signOut}`, () => {
        current = null
        return HttpResponse.json({ success: true })
      }),
      http.post(`*${PATHS.onboarding}`, () => {
        current = { ...INFO, onboarded: true }
        return data(current as never)
      }),
    ],
  }
}
