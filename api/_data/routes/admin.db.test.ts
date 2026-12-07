import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { profiles, user } from '../../_db/schema.ts'
import { seed } from '../../_db/seed/index.ts'
import { createTestDb, resetTestDb } from '../../test/db.ts'
import { cookieOf, createTestApp, type TestApp } from '../../test/request.ts'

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
const NOW = new Date('2026-12-07T12:00:00.000Z')

describe('admin routes', () => {
  async function people() {
    const ownerRes = await app.signUp({ name: 'Owner Person', email: 'owner@x.io' })
    const mayaRes = await app.signUp({ name: 'Maya Rosen', email: 'maya@x.io' })
    const maya = (await body<{ user: { id: string } }>(mayaRes)).user
    return { owner: cookieOf(ownerRes), maya: cookieOf(mayaRes), mayaId: maya.id }
  }
  const reset = (path: string, cookie: string | undefined, newPassword: unknown) =>
    app.dataFetch(path, { ...(cookie ? { cookie } : {}), body: { newPassword } })

  it('lets an admin reset a password: the old sessions die, the old password fails, the new one works', async () => {
    const { owner, maya, mayaId } = await people()
    expect((await app.dataFetch('/api/data/me', { cookie: maya })).status).toBe(200)
    const res = await reset(`/api/data/admin/accounts/${mayaId}/password`, owner, 'brand-new-pass')
    expect(res.status).toBe(204)
    expect((await app.dataFetch('/api/data/me', { cookie: maya })).status).toBe(401)
    expect((await app.signIn('maya@x.io', 'longenough')).status).toBe(401)
    const fresh = await app.signIn('maya@x.io', 'brand-new-pass')
    expect(fresh.status).toBe(200)
    expect((await app.dataFetch('/api/data/me', { cookie: cookieOf(fresh) })).status).toBe(200)
    expect((await app.dataFetch('/api/data/me', { cookie: owner })).status).toBe(200) // only that person's sessions
  })

  it('refuses a member (403, nothing changes) and a visitor (401)', async () => {
    const { maya, mayaId } = await people()
    const res = await reset(`/api/data/admin/accounts/${mayaId}/password`, maya, 'brand-new-pass')
    expect(res.status).toBe(403)
    expect((await errorOf(res)).code).toBe('forbidden')
    expect((await app.signIn('maya@x.io', 'longenough')).status).toBe(200)
    expect((await app.signIn('maya@x.io', 'brand-new-pass')).status).toBe(401)
    expect((await app.dataFetch('/api/data/me', { cookie: maya })).status).toBe(200)
    expect((await reset(`/api/data/admin/accounts/${mayaId}/password`, undefined, 'brand-new-pass')).status).toBe(401)
  })

  it('answers 404 for a seed person, 404 for an unknown id and 400 for a short or oversized password', async () => {
    await seed(db(), NOW)
    const { owner, mayaId } = await people()
    expect((await reset('/api/data/admin/accounts/u-maya/password', owner, 'brand-new-pass')).status).toBe(404)
    expect((await reset('/api/data/admin/accounts/nobody/password', owner, 'brand-new-pass')).status).toBe(404)
    expect((await reset(`/api/data/admin/accounts/${mayaId}/password`, owner, '1234567')).status).toBe(400)
    expect((await reset(`/api/data/admin/accounts/${mayaId}/password`, owner, 'x'.repeat(129))).status).toBe(400)
    expect((await reset(`/api/data/admin/accounts/${mayaId}/password`, owner, undefined)).status).toBe(400)
    expect((await app.signIn('maya@x.io', 'longenough')).status).toBe(200)
  })

  it('lists accounts with passwords only (no seed people), newest first, with emails; a member gets 403', async () => {
    await seed(db(), NOW)
    const { owner, maya } = await people()
    const res = await app.dataFetch('/api/data/admin/accounts', { cookie: owner })
    expect(res.status).toBe(200)
    const list = (await body<{ data: { userId: string; displayName: string; handle: string; email: string; createdAt: string }[] }>(res)).data
    expect(list.map((a) => a.email)).toEqual(['maya@x.io', 'owner@x.io'])
    expect(list[0]).toMatchObject({ displayName: 'Maya Rosen', handle: 'maya-rosen-2' }) // the seed person Maya Rosen holds maya-rosen
    expect(Object.keys(list[0]!).sort()).toEqual(['createdAt', 'displayName', 'email', 'handle', 'userId'])
    expect(JSON.stringify(list)).not.toMatch(/password|longenough/i)
    expect((await app.dataFetch('/api/data/admin/accounts', { cookie: maya })).status).toBe(403)
    expect((await app.dataFetch('/api/data/admin/accounts')).status).toBe(401)
  })

  it('refuses an admin resetting their own password (use change-password); another admin may be reset', async () => {
    const { owner } = await people()
    const [ownerRow] = await handle.db.select({ id: user.id }).from(user).where(eq(user.email, 'owner@x.io'))
    const res = await reset(`/api/data/admin/accounts/${ownerRow!.id}/password`, owner, 'brand-new-pass')
    expect(res.status).toBe(403)
    const error = await errorOf(res)
    expect(error.code).toBe('forbidden')
    expect(error.message).toMatch(/change password/i)
    expect((await app.signIn('owner@x.io', 'longenough')).status).toBe(200)
    expect((await app.dataFetch('/api/data/me', { cookie: owner })).status).toBe(200)

    // a second admin can be reset by the first
    const second = createTestApp(handle.db, { env: { adminEmails: ['owner@x.io', 'second@x.io'] } })
    const secondSignUp = await second.signUp({ name: 'Second Admin', email: 'second@x.io' })
    const secondId = (await body<{ user: { id: string } }>(secondSignUp)).user.id
    expect((await reset(`/api/data/admin/accounts/${secondId}/password`, owner, 'brand-new-pass')).status).toBe(204)
    expect((await app.signIn('second@x.io', 'brand-new-pass')).status).toBe(200)
  })

  it('lists an account whose profile is missing, with a null handle', async () => {
    const { owner, mayaId } = await people()
    await handle.db.delete(profiles).where(eq(profiles.userId, mayaId))
    const list = (await body<{ data: { email: string; handle: string | null }[] }>(await app.dataFetch('/api/data/admin/accounts', { cookie: owner }))).data
    expect(list.map((a) => [a.email, a.handle])).toEqual([['maya@x.io', null], ['owner@x.io', 'owner-person']])
  })

  it('never exposes the admin plugin over HTTP', async () => {
    const { owner, mayaId } = await people()
    for (const path of ['/api/auth/admin/set-user-password', '/api/auth/admin/list-users', '/api/auth/admin/remove-user', '/api/auth/update-user']) {
      const res = await app.authFetch(path, { cookie: owner, body: { userId: mayaId, newPassword: 'hijacked-pass' } })
      expect(res.status).toBe(404)
    }
    expect((await app.signIn('maya@x.io', 'hijacked-pass')).status).toBe(401)
  })
})
