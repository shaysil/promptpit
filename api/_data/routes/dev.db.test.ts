// The dev routes (PLAN M2.12, SPEC §6.11, §8.5; Review focus 9): /api/data/dev/act-as, /simulate and /reset answer 404
// unless the server runs locally against a local database (`serverEnv().devTools`), whoever asks, admin included.
import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { media, posts, session } from '../../_db/schema.ts'
import { SEED_MEDIA_FILES, SEED_POSTS, seed, U } from '../../_db/seed/index.ts'
import { trustedOriginsFor } from '../../_auth/auth.ts'
import { createTestDb, resetTestDb } from '../../_test/db.ts'
import { makePost } from '../../_test/factories.ts'
import { cookieOf, createTestApp, TEST_ORIGIN, type TestApp } from '../../_test/request.ts'
import { LOCAL_DB_URL, serverEnv, type ServerEnv } from '../../_lib/env.ts'
import { createRouter } from '../router.ts'
import { createDataRoutes } from './index.ts'

type Handle = Awaited<ReturnType<typeof createTestDb>>
let handle: Handle
let app: TestApp
beforeAll(async () => {
  handle = await createTestDb()
})
afterAll(async () => {
  await handle.drop()
})
beforeEach(async () => {
  await resetTestDb(handle)
  app = createTestApp(handle.db, { now: () => NOW })
})

const NOW = new Date('2026-12-07T12:00:00.000Z')
const db = () => handle.db
const STRONG = 'a-strong-test-only-secret-0123456789-abcdef'
const PATHS = ['/api/data/dev/act-as', '/api/data/dev/simulate', '/api/data/dev/reset'] as const
const BODIES: Record<(typeof PATHS)[number], unknown> = {
  '/api/data/dev/act-as': { userId: U.omar },
  '/api/data/dev/simulate': { targetUserId: U.dana },
  '/api/data/dev/reset': {},
}
const seedPostCount = async () => (await db().select({ n: sql<number>`count(*)::int` }).from(posts).where(eq(posts.isSeed, true)))[0]!.n

/** Environments where the tools must be off: deployed (either platform), or a remote database opted into locally. */
const OFF: Array<[string, Record<string, string>]> = [
  ['VERCEL=1', { VERCEL: '1', DATABASE_URL: LOCAL_DB_URL, BETTER_AUTH_SECRET: STRONG, BETTER_AUTH_URL: 'https://pit.example' }],
  ['RENDER=true', { RENDER: 'true', DATABASE_URL: LOCAL_DB_URL, BETTER_AUTH_SECRET: STRONG, BETTER_AUTH_URL: 'https://pit.example' }],
  [
    'a non-local database with PP_ALLOW_REMOTE_DB=1',
    { DATABASE_URL: 'postgres://u:p@db.example.com:5432/pit', PP_ALLOW_REMOTE_DB: '1', BETTER_AUTH_SECRET: STRONG, BETTER_AUTH_URL: TEST_ORIGIN },
  ],
]

/** The data router as it would run with `env`, on the test app's database and auth (sessions made by the test app). */
function routerWith(env: ServerEnv) {
  return createRouter(createDataRoutes({ db, auth: () => app.auth, env: () => env, now: () => NOW }), {
    allowedOrigins: () => trustedOriginsFor(app.env),
  })
}
const post = (path: string, body: unknown, cookie?: string) =>
  new Request(new URL(path, TEST_ORIGIN), {
    method: 'POST',
    headers: { origin: TEST_ORIGIN, 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  })

describe('dev routes when devTools is false', () => {
  it.each(OFF)('%s: all three answer 404, even for an admin, and change nothing', async (_name, source) => {
    const env = serverEnv(source)
    expect(env.devTools).toBe(false)
    await seed(db(), NOW)
    await db().delete(posts).where(eq(posts.id, SEED_POSTS[0]!.id))
    const before = await seedPostCount()
    const admin = cookieOf(await app.signUpVerified({ name: 'Owner Person', email: 'owner@x.io' }))
    const member = cookieOf(await app.signUp({ name: 'Maya Rosen', email: 'maya@x.io' }))
    const router = routerWith(env)

    for (const path of PATHS) {
      for (const cookie of [admin, member, undefined]) {
        const res = await router(post(path, BODIES[path], cookie))
        expect(res.status, `${path} ${cookie ? 'signed in' : 'signed out'}`).toBe(404)
        expect(res.headers.get('set-cookie')).toBeNull()
        expect(((await res.json()) as { error: { code: string } }).error.code).toBe('not_found')
      }
    }
    expect(await db().select().from(session).where(eq(session.userId, U.omar))).toHaveLength(0)
    expect(await seedPostCount()).toBe(before)
    // Any other method is the same 404 as an unknown path: no 405, no Allow header naming POST.
    const unknown = await router(new Request(new URL('/api/data/dev/nothing-here', TEST_ORIGIN), { headers: { cookie: admin } }))
    expect(unknown.status).toBe(404)
    const unknownBody = await unknown.text()
    for (const path of PATHS) {
      for (const method of ['GET', 'HEAD', 'PUT', 'PATCH', 'DELETE']) {
        const res = await router(
          new Request(new URL(path, TEST_ORIGIN), { method, headers: { cookie: admin, ...(method === 'GET' || method === 'HEAD' ? {} : { origin: TEST_ORIGIN }) } }),
        )
        expect(res.status, `${method} ${path}`).toBe(404)
        expect(res.headers.get('allow'), `${method} ${path}`).toBeNull()
        if (method !== 'HEAD') expect(await res.text()).toBe(unknownBody)
      }
    }
    // And /me says so, so the client hides the panel.
    const me = await router(new Request(new URL('/api/data/me', TEST_ORIGIN), { headers: { cookie: admin } }))
    expect(((await me.json()) as { data: { devTools?: boolean } }).data.devTools).toBe(false)
  })
})

describe('dev routes when devTools is true (local server, local database)', () => {
  it('need a session (401) and a same-origin request (403)', async () => {
    expect(app.env.devTools).toBe(true)
    for (const path of PATHS) {
      expect((await app.dataFetch(path, { body: BODIES[path] })).status).toBe(401)
    }
    const member = cookieOf(await app.signUp({ name: 'Maya Rosen', email: 'maya@x.io' }))
    const res = await app.dataFetch('/api/data/dev/reset', { body: {}, cookie: member, origin: 'http://evil.example' })
    expect(res.status).toBe(403)
  })

  it('a method other than POST is 405 with Allow: POST', async () => {
    const member = cookieOf(await app.signUp({ name: 'Maya Rosen', email: 'maya@x.io' }))
    const res = await app.dataFetch('/api/data/dev/reset', { method: 'GET', cookie: member })
    expect(res.status).toBe(405)
    expect(res.headers.get('allow')).toBe('POST')
  })

  it('/me reports devTools', async () => {
    const member = cookieOf(await app.signUp({ name: 'Maya Rosen', email: 'maya@x.io' }))
    const me = await app.dataFetch('/api/data/me', { cookie: member })
    expect(((await me.json()) as { data: { devTools?: boolean } }).data.devTools).toBe(true)
  })

  it('act-as u-omar sets a session cookie for Omar: GET /me returns Omar', async () => {
    await seed(db(), NOW)
    const member = cookieOf(await app.signUp({ name: 'Maya Rosen', email: 'maya@x.io' }))
    const res = await app.dataFetch('/api/data/dev/act-as', { body: { userId: U.omar }, cookie: member })
    expect(res.status).toBe(204)
    const omar = cookieOf(res)
    expect(omar).toMatch(/^better-auth\.session_token=/)
    const me = await app.dataFetch('/api/data/me', { cookie: omar })
    expect(me.status).toBe(200)
    const info = ((await me.json()) as { data: { user: { id: string; displayName: string } } }).data
    expect(info.user).toMatchObject({ id: U.omar, displayName: 'Omar Haddad' })
  })

  it('act-as an unknown id is 404, and a malformed body 400', async () => {
    await seed(db(), NOW)
    const member = cookieOf(await app.signUp({ name: 'Maya Rosen', email: 'maya@x.io' }))
    const unknown = await app.dataFetch('/api/data/dev/act-as', { body: { userId: 'nobody' }, cookie: member })
    expect(unknown.status).toBe(404)
    expect(unknown.headers.get('set-cookie')).toBeNull()
    expect((await app.dataFetch('/api/data/dev/act-as', { body: { userId: '' }, cookie: member })).status).toBe(400)
    expect((await app.dataFetch('/api/data/dev/act-as', { body: { userId: U.omar, extra: 1 }, cookie: member })).status).toBe(400)
  })

  it('simulate defaults to the caller and returns { actions }', async () => {
    await seed(db(), NOW)
    const res = await app.signUp({ name: 'Maya Rosen', email: 'maya@x.io' })
    const { user } = (await res.json()) as { user: { id: string } }
    await makePost(db(), user.id)
    const sim = await app.dataFetch('/api/data/dev/simulate', { body: {}, cookie: cookieOf(res) })
    expect(sim.status).toBe(200)
    const { actions } = ((await sim.json()) as { data: { actions: number } }).data
    expect(actions).toBeGreaterThanOrEqual(1)
    const [own] = await db().select().from(posts).where(eq(posts.authorId, user.id))
    expect(own!.likeCount + own!.commentCount).toBeGreaterThan(0)
  })

  it('simulate for another person, and an unknown target is 404', async () => {
    await seed(db(), NOW)
    const member = cookieOf(await app.signUp({ name: 'Maya Rosen', email: 'maya@x.io' }))
    const sim = await app.dataFetch('/api/data/dev/simulate', { body: { targetUserId: U.dana }, cookie: member })
    expect(sim.status).toBe(200)
    expect(((await sim.json()) as { data: { actions: number } }).data.actions).toBeGreaterThanOrEqual(3)
    expect((await app.dataFetch('/api/data/dev/simulate', { body: { targetUserId: 'nobody' }, cookie: member })).status).toBe(404)
  })

  it('reset restores the seed posts and returns { inserted }', async () => {
    await seed(db(), NOW)
    await db().delete(posts).where(eq(posts.id, SEED_POSTS[0]!.id))
    const member = cookieOf(await app.signUp({ name: 'Maya Rosen', email: 'maya@x.io' }))
    const res = await app.dataFetch('/api/data/dev/reset', { body: {}, cookie: member })
    expect(res.status).toBe(200)
    expect(((await res.json()) as { data: { inserted: number } }).data.inserted).toBeGreaterThan(0)
    expect(await seedPostCount()).toBe(SEED_POSTS.length)
    // The caller's own session survives (a local account stays).
    expect((await app.dataFetch('/api/data/me', { cookie: member })).status).toBe(200)
  })

  it('reset writes the seed images to the blob store the routes use, and a second reset replaces them without a leftover key', async () => {
    const member = cookieOf(await app.signUp({ name: 'Local Person', email: 'local@x.io' }))
    expect((await app.dataFetch('/api/data/dev/reset', { body: {}, cookie: member })).status).toBe(200)
    const keys = app.blobs.keys().sort()
    expect(keys).toHaveLength(SEED_MEDIA_FILES.length * 2)
    expect(keys.every((k) => app.blobs.stateOf(k) === 'attached')).toBe(true)
    expect((await db().select({ id: media.id }).from(media).where(eq(media.isSeed, true))).length).toBe(SEED_MEDIA_FILES.length)
    expect((await app.dataFetch('/api/data/dev/reset', { body: {}, cookie: member })).status).toBe(200)
    expect(app.blobs.keys().sort()).toEqual(keys)
  })
})
