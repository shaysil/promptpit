// Every M2.8 route needs a session, and every changing one a same-origin request (PLAN M2.8 tests, Review focus 3 and 9).
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DATA_ROUTES } from '../../../shared/data-api.ts'
import { createTestDb } from '../../test/db.ts'
import { signUpCast, type Person } from '../../test/cast.ts'
import { createTestApp, type TestApp } from '../../test/request.ts'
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
]

describe('M2.8 routes', () => {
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
