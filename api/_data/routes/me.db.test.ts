import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { SessionInfo } from '../../../shared/data-api.ts'
import { profiles, session } from '../../_db/schema.ts'
import { createTestDb, resetTestDb } from '../../_test/db.ts'
import { cookieOf, createTestApp, type TestApp } from '../../_test/request.ts'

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
  app = createTestApp(handle.db)
})

const db = () => handle.db
const body = async <T = Record<string, unknown>>(response: Response): Promise<T> => (await response.json()) as T
const errorOf = async (response: Response) => (await body<{ error: { code: string; message: string; reason?: string } }>(response)).error

describe('GET /me', () => {
  it('is 401 without a cookie or with a garbage cookie', async () => {
    const res = await app.dataFetch('/api/data/me')
    expect(res.status).toBe(401)
    expect((await errorOf(res)).code).toBe('unauthenticated')
    expect((await app.dataFetch('/api/data/me', { cookie: 'better-auth.session_token=nope.nope' })).status).toBe(401)
  })

  it('returns SessionInfo with no password fields after sign-up', async () => {
    const signUp = await app.signUp()
    const res = await app.dataFetch('/api/data/me', { cookie: cookieOf(signUp) })
    expect(res.status).toBe(200)
    const text = await res.text()
    const info = (JSON.parse(text) as { data: SessionInfo }).data
    expect(info).toMatchObject({ email: 'maya@x.io', onboarded: false, user: { handle: 'maya-rosen', displayName: 'Maya Rosen', role: 'member', locale: 'en' } })
    expect(text).not.toMatch(/password|longenough|token|hash/i)
  })

  it('is 401 for a session whose expires_at is in the past', async () => {
    const signUp = await app.signUp()
    const cookie = cookieOf(signUp)
    expect((await app.dataFetch('/api/data/me', { cookie })).status).toBe(200)
    await db().update(session).set({ expiresAt: new Date(Date.now() - 86_400_000) })
    expect((await app.dataFetch('/api/data/me', { cookie })).status).toBe(401)
  })
})

describe('POST /me/onboarding', () => {
  it('stores the handle lowercase and marks the person onboarded', async () => {
    const cookie = cookieOf(await app.signUp())
    const res = await app.dataFetch('/api/data/me/onboarding', { cookie, body: { handle: 'Maya-R', bio: ' hello ' } })
    expect(res.status).toBe(200)
    const info = (await body<{ data: SessionInfo }>(res)).data
    expect(info.onboarded).toBe(true)
    expect(info.user).toMatchObject({ handle: 'maya-r', bio: 'hello' })
    const [stored] = await db().select().from(profiles).where(eq(profiles.userId, info.user.id))
    expect(stored).toMatchObject({ handle: 'maya-r', bio: 'hello' })
    expect(stored!.onboardedAt).not.toBeNull()
  })

  it('answers 409 handle_taken for a taken handle (and stays not onboarded), 400 for a reserved or missing one', async () => {
    await app.signUp({ name: 'Taken Name', email: 't@x.io' })
    const cookie = cookieOf(await app.signUp({ name: 'Maya Rosen', email: 'maya@x.io' }))
    const taken = await app.dataFetch('/api/data/me/onboarding', { cookie, body: { handle: 'TAKEN-name' } })
    expect(taken.status).toBe(409)
    expect(await errorOf(taken)).toMatchObject({ code: 'conflict', reason: 'handle_taken' })
    expect((await app.dataFetch('/api/data/me/onboarding', { cookie, body: { handle: 'me' } })).status).toBe(400)
    expect((await app.dataFetch('/api/data/me/onboarding', { cookie, body: { bio: 'x' } })).status).toBe(400)
    expect((await app.dataFetch('/api/data/me/onboarding', { cookie, body: { handle: 'ok-name', role: 'admin' } })).status).toBe(400)
    const info = (await body<{ data: SessionInfo }>(await app.dataFetch('/api/data/me', { cookie }))).data
    expect(info).toMatchObject({ onboarded: false, user: { handle: 'maya-rosen' } })
    expect((await app.dataFetch('/api/data/me/onboarding', { body: { handle: 'abc-def' } })).status).toBe(401)
  })
})
