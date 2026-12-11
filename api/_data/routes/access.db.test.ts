// Every M2.8 and M2.9 route needs a session, and every changing one a same-origin request (PLAN M2.8 tests, Review focus 3 and 9).
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DATA_ROUTES } from '../../../shared/data-api.ts'
import { createTestDb } from '../../_test/db.ts'
import { signUpCast, type Person } from '../../_test/cast.ts'
import { createTestApp, type TestApp } from '../../_test/request.ts'
import { createDataRoutes } from './index.ts'

type Handle = Awaited<ReturnType<typeof createTestDb>>
let handle: Handle
let app: TestApp
let me: Person

beforeAll(async () => {
  handle = await createTestDb()
  app = createTestApp(handle.db)
  ;[me] = (await signUpCast(app, ['Ava Author'], -1)) as [Person]
})
afterAll(async () => {
  await handle.drop()
})

const text = { type: 'text', caption: 'x' }
const repo = { owner: 'mdn', name: 'dom-examples', url: 'https://github.com/mdn/dom-examples' }
type Row = { method: string; path: string; pattern: string; body?: unknown }
const ROUTES: Row[] = [
  { method: 'GET', path: DATA_ROUTES.feed(), pattern: '/feed' },
  { method: 'GET', path: DATA_ROUTES.userPosts('u1'), pattern: '/users/:id/posts' },
  { method: 'GET', path: DATA_ROUTES.userPostCounts('u1'), pattern: '/users/:id/post-counts' },
  { method: 'GET', path: DATA_ROUTES.post('p1'), pattern: '/posts/:id' },
  { method: 'POST', path: DATA_ROUTES.posts(), pattern: '/posts', body: text },
  { method: 'PATCH', path: DATA_ROUTES.post('p1'), pattern: '/posts/:id', body: { caption: 'y' } },
  { method: 'DELETE', path: DATA_ROUTES.post('p1'), pattern: '/posts/:id' },
  { method: 'PUT', path: DATA_ROUTES.postRepo('p1'), pattern: '/posts/:id/repo', body: repo },
  { method: 'GET', path: DATA_ROUTES.models(), pattern: '/models' },
  { method: 'GET', path: DATA_ROUTES.postComments('p1'), pattern: '/posts/:id/comments' },
  { method: 'POST', path: DATA_ROUTES.postComments('p1'), pattern: '/posts/:id/comments', body: { body: 'hi' } },
  { method: 'PATCH', path: DATA_ROUTES.comment('c1'), pattern: '/comments/:id', body: { body: 'hi' } },
  { method: 'DELETE', path: DATA_ROUTES.comment('c1'), pattern: '/comments/:id' },
  { method: 'GET', path: DATA_ROUTES.postLike('p1'), pattern: '/posts/:id/like' },
  { method: 'PUT', path: DATA_ROUTES.postLike('p1'), pattern: '/posts/:id/like' },
  { method: 'DELETE', path: DATA_ROUTES.postLike('p1'), pattern: '/posts/:id/like' },
  { method: 'GET', path: DATA_ROUTES.postLikers('p1'), pattern: '/posts/:id/likers' },
  // M2.9
  { method: 'GET', path: DATA_ROUTES.users(), pattern: '/users' },
  { method: 'GET', path: DATA_ROUTES.user('u1'), pattern: '/users/:id' },
  { method: 'GET', path: DATA_ROUTES.userByHandle('maya'), pattern: '/users/by-handle/:handle' },
  { method: 'PATCH', path: DATA_ROUTES.user('u1'), pattern: '/users/:id', body: { bio: 'x' } },
  { method: 'GET', path: DATA_ROUTES.userFriends('u1'), pattern: '/users/:id/friends' },
  { method: 'GET', path: DATA_ROUTES.userFriendIds('u1'), pattern: '/users/:id/friend-ids' },
  { method: 'GET', path: DATA_ROUTES.friendState('u1'), pattern: '/friends/state/:otherId' },
  { method: 'POST', path: DATA_ROUTES.friendRequests(), pattern: '/friends/requests', body: { toId: 'u1' } },
  { method: 'DELETE', path: DATA_ROUTES.friendRequestTo('u1'), pattern: '/friends/requests/to/:toId' },
  { method: 'POST', path: DATA_ROUTES.friendRequestAccept('r1'), pattern: '/friends/requests/:id/accept' },
  { method: 'POST', path: DATA_ROUTES.friendRequestDecline('r1'), pattern: '/friends/requests/:id/decline' },
  { method: 'DELETE', path: DATA_ROUTES.friend('u1'), pattern: '/friends/:otherId' },
  { method: 'GET', path: DATA_ROUTES.incomingRequests(), pattern: '/friends/incoming' },
  { method: 'GET', path: DATA_ROUTES.friendSuggestions(), pattern: '/friends/suggestions' },
  { method: 'GET', path: DATA_ROUTES.notifications(), pattern: '/notifications' },
  { method: 'GET', path: DATA_ROUTES.unreadCount(), pattern: '/notifications/unread-count' },
  { method: 'POST', path: DATA_ROUTES.notificationRead('n1'), pattern: '/notifications/:id/read' },
  { method: 'POST', path: DATA_ROUTES.notificationsReadAll(), pattern: '/notifications/read-all' },
  { method: 'GET', path: DATA_ROUTES.alertPrefs(), pattern: '/prefs/alerts' },
  { method: 'PATCH', path: DATA_ROUTES.alertPrefs(), pattern: '/prefs/alerts', body: { like: false } },
  // M6.2: a proxy route mounted in the data router (no outbound request is mocked, so one would fail the test).
  { method: 'GET', path: '/api/data/embed-check?url=https%3A%2F%2Fsite.test%2F', pattern: '/embed-check' },
  // M6.3: the GitHub repo route (no GitHub response is mocked either).
  { method: 'GET', path: '/api/data/github/repo?owner=mdn&repo=dom-examples', pattern: '/github/repo' },
  // M6.4: the code viewer's GitHub routes (no GitHub response is mocked).
  { method: 'GET', path: '/api/data/github/tree?owner=mdn&repo=dom-examples&ref=main', pattern: '/github/tree' },
  { method: 'GET', path: '/api/data/github/file?owner=mdn&repo=dom-examples&ref=main&path=README.md', pattern: '/github/file' },
  { method: 'GET', path: '/api/data/github/readme?owner=mdn&repo=dom-examples', pattern: '/github/readme' },
  // M7.1: the link preview (no site is mocked, so an outbound request would fail the test).
  { method: 'GET', path: '/api/data/link-preview?url=https%3A%2F%2Fsite.test%2F', pattern: '/link-preview' },
]

describe('M2.8 and M2.9 routes', () => {
  it('are all registered (method and path) in createDataRoutes', () => {
    const registered = createDataRoutes({ db: () => handle.db, auth: () => app.auth }).map((r) => `${r.method} ${r.path}`)
    for (const row of ROUTES) expect(registered, `${row.method} ${row.pattern}`).toContain(`${row.method} ${row.pattern}`)
  })

  it.each(ROUTES)('$method $path: no cookie is 401 unauthenticated, and a garbage cookie too', async ({ method, path, body }) => {
    for (const cookie of [undefined, 'better-auth.session_token=nope.nope']) {
      const res = await app.dataFetch(path, { method, ...(cookie ? { cookie } : {}), ...(body !== undefined ? { body } : {}) })
      expect(res.status).toBe(401)
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe('unauthenticated')
    }
  })

  it.each(ROUTES.filter((r) => r.method !== 'GET'))('$method $path: without a same-origin Origin header it is 403 bad_origin', async ({ method, path, body }) => {
    for (const origin of [null, 'http://evil.example', 'null']) {
      const res = await app.dataFetch(path, { method, cookie: me.cookie, origin, ...(body !== undefined ? { body } : {}) })
      expect(res.status, String(origin)).toBe(403)
      const error = ((await res.json()) as { error: { code: string; reason?: string } }).error
      expect(error).toMatchObject({ code: 'bad_origin', reason: 'bad_origin' })
    }
  })
})
