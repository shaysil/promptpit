import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { SOCIAL_PROVIDERS } from '../../../shared/domain/social.ts'
import { newId } from '../../../shared/domain/ids.ts'
import { DATA_ROUTES } from '../../../shared/data-api.ts'
import { mediaKey, thumbKey } from '../../../shared/rules/media.ts'
import { account, media, postImages, profiles, session, user, verification } from '../../_db/schema.ts'
import { seed, U } from '../../_db/seed/index.ts'
import { createTestDb, resetTestDb } from '../../_test/db.ts'
import { fakeProvider, socialFlow, TEST_OAUTH } from '../../_test/oauth.ts'
import { cookieOf, createTestApp, type TestApp } from '../../_test/request.ts'
import { WS_CLOSE } from '../../../shared/rules/realtime.ts'
import { recordingPublisher } from '../../_realtime/publisher.ts'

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
  app = createTestApp(handle.db, { env: { oauth: TEST_OAUTH } })
})

const db = () => handle.db
const body = async <T = Record<string, unknown>>(response: Response): Promise<T> => (await response.json()) as T
const errorOf = async (response: Response) => (await body<{ error: { code: string; message: string; reason?: string } }>(response)).error
const NOW = new Date('2026-12-07T12:00:00.000Z')

describe('admin routes', () => {
  async function people() {
    const ownerRes = await app.signUpVerified({ name: 'Owner Person', email: 'owner@x.io' })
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
    expect((await reset(`/api/data/admin/accounts/${U.maya}/password`, owner, 'brand-new-pass')).status).toBe(404)
    expect((await reset('/api/data/admin/accounts/nobody/password', owner, 'brand-new-pass')).status).toBe(404)
    expect((await reset(`/api/data/admin/accounts/${mayaId}/password`, owner, '1234567')).status).toBe(400)
    expect((await reset(`/api/data/admin/accounts/${mayaId}/password`, owner, 'x'.repeat(129))).status).toBe(400)
    expect((await reset(`/api/data/admin/accounts/${mayaId}/password`, owner, undefined)).status).toBe(400)
    expect((await app.signIn('maya@x.io', 'longenough')).status).toBe(200)
  })

  it('lists real accounts (no seed people), newest first, with emails; a member gets 403', async () => {
    await seed(db(), NOW)
    const { owner, maya } = await people()
    const res = await app.dataFetch('/api/data/admin/accounts', { cookie: owner })
    expect(res.status).toBe(200)
    const list = (await body<{ data: { userId: string; displayName: string; handle: string; email: string; createdAt: string }[] }>(res)).data
    expect(list.map((a) => a.email)).toEqual(['maya@x.io', 'owner@x.io'])
    expect(list[0]).toMatchObject({ displayName: 'Maya Rosen', handle: 'maya-rosen-2', hasPassword: true, blocked: false }) // the seed person Maya Rosen holds maya-rosen
    expect(Object.keys(list[0]!).sort()).toEqual(['blocked', 'createdAt', 'displayName', 'email', 'handle', 'hasPassword', 'userId'])
    expect(JSON.stringify(list).replaceAll('"hasPassword"', '')).not.toMatch(/password|longenough/i)
    const hashes = (await db().select().from(account)).map((a) => a.password!)
    for (const hash of hashes) expect(JSON.stringify(list)).not.toContain(hash)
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

  it('a reset admin is stored as a member and is a member at the next sign-in', async () => {
    const both = createTestApp(handle.db, { env: { adminEmails: ['owner@x.io', 'second@x.io'] } })
    const first = cookieOf(await both.signUpVerified({ name: 'Owner Person', email: 'owner@x.io' }))
    const secondRes = await both.signUpVerified({ name: 'Second Admin', email: 'second@x.io' })
    const secondId = (await body<{ user: { id: string } }>(secondRes)).user.id
    const roleOf = async (cookie: string) => (await body<{ data: { user: { role: string } } }>(await both.dataFetch('/api/data/me', { cookie }))).data.user.role
    expect(await roleOf(cookieOf(secondRes))).toBe('admin')

    const res = await both.dataFetch(`/api/data/admin/accounts/${secondId}/password`, { cookie: first, body: { newPassword: 'brand-new-pass' } })
    expect(res.status).toBe(204)
    const [stored] = await handle.db.select().from(user).where(eq(user.id, secondId))
    expect(stored).toMatchObject({ emailVerified: false, role: 'user' })
    const signedIn = await both.signIn('second@x.io', 'brand-new-pass')
    expect(signedIn.status).toBe(200)
    expect(await roleOf(cookieOf(signedIn))).toBe('member')
    expect(await roleOf(first)).toBe('admin')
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

// GitHub and Google sign-ins, and Block / Unblock (PLAN MS.2, design rule 8 and "Blocking a member").

const JOIN = { requestSignUp: true, inviteCode: 'Cohort-7' } as const
const OMAR = { id: '5005', email: 'omar@x.io', name: 'Omar Haddad' }

async function passwordAccount(name: string, email: string) {
  // The ADMIN_EMAILS address has to be verified to be an admin (SEC.1); everyone else signs up as usual.
  const res = email === 'owner@x.io' ? await app.signUpVerified({ name, email }) : await app.signUp({ name, email })
  const { user: created } = await body<{ user: { id: string } }>(res)
  return { id: created.id, cookie: cookieOf(res) }
}
/** An account made with GitHub: no password. */
async function githubAccount() {
  fakeProvider('github', OMAR)
  const { callback } = await socialFlow(app, 'github', JOIN)
  const [row] = await db().select().from(user).where(eq(user.email, OMAR.email))
  return { id: row!.id, cookie: cookieOf(callback!) }
}
const connect = async (provider: 'github' | 'google', who: { cookie: string }, profile: { id: string; email: string }) => {
  fakeProvider(provider, profile)
  const { callback } = await socialFlow(app, provider, { path: '/link-social', cookie: who.cookie })
  expect(callback!.headers.get('location')).toBe('/after')
}
const methods = async (userId: string) => (await db().select().from(account).where(eq(account.userId, userId))).map((a) => a.providerId).sort()
const sessionsOf = async (userId: string) => (await db().select().from(session).where(eq(session.userId, userId))).length
const post = (path: string, cookie?: string) => app.dataFetch(path, { method: 'POST', ...(cookie ? { cookie } : {}) })
const block = (userId: string, cookie?: string) => post(`/api/data/admin/accounts/${userId}/block`, cookie)
const unblock = (userId: string, cookie?: string) => post(`/api/data/admin/accounts/${userId}/unblock`, cookie)
const resetPassword = (userId: string, cookie: string) =>
  app.dataFetch(`/api/data/admin/accounts/${userId}/password`, { cookie, body: { newPassword: 'brand-new-pass' } })
interface Row {
  userId: string
  email: string
  hasPassword: boolean
  blocked: boolean
}
const listAccounts = async (cookie: string) => (await body<{ data: Row[] }>(await app.dataFetch('/api/data/admin/accounts', { cookie }))).data
/** Signs in through the provider and returns the `error` it came back with, or null with the session cookie set. */
async function providerSignIn(provider: 'github' | 'google') {
  const { callback } = await socialFlow(app, provider)
  const url = new URL(callback!.headers.get('location')!, 'http://localhost:5173')
  const signedIn = callback!.headers.getSetCookie().some((line) => /session_token=[^;]+/.test(line))
  return { path: url.pathname, error: url.searchParams.get('error'), signedIn }
}

describe('an admin deletes an image post (PLAN IM.10)', () => {
  it('removes the post, the image rows and the objects of another person\'s post; a member still cannot', async () => {
    const owner = cookieOf(await app.signUpVerified({ name: 'Owner Person', email: 'owner@x.io' }))
    const mayaRes = await app.signUp({ name: 'Maya Rosen', email: 'maya@x.io' })
    const maya = cookieOf(mayaRes)
    const mayaId = (await body<{ user: { id: string } }>(mayaRes)).user.id
    const bob = cookieOf(await app.signUp({ name: 'Bob Reader', email: 'bob@x.io' }))
    const id = newId()
    await db().insert(media).values({ id, ownerId: mayaId, kind: 'post', mime: 'image/webp', width: 40, height: 30, bytes: 1000, status: 'ready', thumb: 'unknown', isSeed: false })
    await app.blobs.put(mediaKey(id), new Uint8Array([1]), 'image/webp', 'unattached')
    await app.blobs.put(thumbKey(id), new Uint8Array([2]), 'image/webp', 'unattached')
    const created = await app.dataFetch(DATA_ROUTES.posts(), { cookie: maya, body: { type: 'image', images: [{ mediaId: id }] } })
    expect(created.status).toBe(201)
    const postId = (await body<{ data: { id: string } }>(created)).data.id
    expect(app.blobs.stateOf(thumbKey(id))).toBe('attached')

    expect((await app.dataFetch(DATA_ROUTES.post(postId), { cookie: bob, method: 'DELETE' })).status).toBe(403)
    expect(await db().select().from(postImages)).toHaveLength(1)

    expect((await app.dataFetch(DATA_ROUTES.post(postId), { cookie: owner, method: 'DELETE' })).status).toBe(204)
    expect(await db().select().from(postImages)).toHaveLength(0)
    expect(await db().select().from(media).where(eq(media.id, id))).toHaveLength(0)
    expect(app.blobs.keys()).toEqual([])
  })
})

describe('accounts with GitHub or Google', () => {
  it('lists social-only accounts without a password, once per person, and no seed people', async () => {
    await seed(db(), NOW)
    const owner = await passwordAccount('Owner Person', 'owner@x.io')
    const maya = await passwordAccount('Maya Rosen', 'maya@x.io')
    await connect('github', maya, { id: '1', email: 'maya.work@y.io' })
    await connect('google', maya, { id: '2', email: 'maya.work@y.io' })
    const omar = await githubAccount()
    const list = await listAccounts(owner.cookie)
    expect(list.map((a) => [a.userId, a.hasPassword, a.blocked])).toEqual([
      [omar.id, false, false],
      [maya.id, true, false],
      [owner.id, true, false],
    ])
  })

  it('a reset removes GitHub and Google, keeps the password and ends every session', async () => {
    const owner = await passwordAccount('Owner Person', 'owner@x.io')
    const maya = await passwordAccount('Maya Rosen', 'maya@x.io')
    // a stranger's GitHub on another address, and a Google account on Maya's own address
    await connect('github', maya, { id: '1', email: 'stranger@y.io' })
    await connect('google', maya, { id: '2', email: 'maya@x.io' })
    expect(await methods(maya.id)).toEqual(['credential', 'github', 'google'])

    expect((await resetPassword(maya.id, owner.cookie)).status).toBe(204)
    expect(await methods(maya.id)).toEqual(['credential'])
    expect(await sessionsOf(maya.id)).toBe(0)
    expect((await app.signIn('maya@x.io', 'brand-new-pass')).status).toBe(200)

    // afterwards the provider sign-ins follow the same-email rules: unknown address, then an unverified password account
    expect(await providerSignIn('github')).toEqual({ path: '/welcome', error: 'signup_disabled', signedIn: false })
    expect(await providerSignIn('google')).toEqual({ path: '/welcome', error: 'account_not_linked', signedIn: false })
    expect(await methods(maya.id)).toEqual(['credential'])
  })

  it("does not link a provider back after a reset, even one that had proven the account's own email", async () => {
    const owner = await passwordAccount('Owner Person', 'owner@x.io')
    const maya = await passwordAccount('Maya Rosen', 'maya@x.io')
    await connect('google', maya, { id: '2', email: 'maya@x.io' })
    expect((await providerSignIn('google')).signedIn).toBe(true) // marks the account's email verified
    const verified = async () => (await db().select().from(user).where(eq(user.id, maya.id)))[0]!.emailVerified
    expect(await verified()).toBe(true)

    expect((await resetPassword(maya.id, owner.cookie)).status).toBe(204)
    expect(await verified()).toBe(false)
    expect(await providerSignIn('google')).toEqual({ path: '/welcome', error: 'account_not_linked', signedIn: false })
    expect(await methods(maya.id)).toEqual(['credential'])
    expect(await sessionsOf(maya.id)).toBe(0)

    // the owner of the account connects it again from Settings
    const cookie = cookieOf(await app.signIn('maya@x.io', 'brand-new-pass'))
    await connect('google', { cookie }, { id: '2', email: 'maya@x.io' })
    expect(await methods(maya.id)).toEqual(['credential', 'google'])
    expect(await providerSignIn('google')).toEqual({ path: '/after', error: null, signedIn: true })
  })

  it("a reset touches only that person's sign-ins", async () => {
    const owner = await passwordAccount('Owner Person', 'owner@x.io')
    const maya = await passwordAccount('Maya Rosen', 'maya@x.io')
    await connect('github', maya, { id: '1', email: 'maya.work@y.io' })
    await connect('google', owner, { id: '2', email: 'owner.work@y.io' })
    expect((await resetPassword(maya.id, owner.cookie)).status).toBe(204)
    expect(await methods(owner.id)).toEqual(['credential', 'google'])
  })

  it('answers 404 to a reset on a social-only account, removing nothing', async () => {
    const owner = await passwordAccount('Owner Person', 'owner@x.io')
    const omar = await githubAccount()
    expect((await resetPassword(omar.id, owner.cookie)).status).toBe(404)
    expect(await methods(omar.id)).toEqual(['github'])
    expect(await sessionsOf(omar.id)).toBe(1)
  })
})

describe('block and unblock', () => {
  /** An admin, and a member with a password and a connected GitHub. */
  async function cast() {
    const owner = await passwordAccount('Owner Person', 'owner@x.io')
    const maya = await passwordAccount('Maya Rosen', 'maya@x.io')
    await connect('github', maya, { id: '1', email: 'maya.work@y.io' })
    return { owner, maya }
  }

  it('block ends the sessions and refuses every sign-in; unblock restores both', async () => {
    const { owner, maya } = await cast()
    const res = await block(maya.id, owner.cookie)
    expect(res.status).toBe(204)
    expect(await sessionsOf(maya.id)).toBe(0)
    expect((await app.dataFetch('/api/data/me', { cookie: maya.cookie })).status).toBe(401)

    const password = await app.signIn('maya@x.io', 'longenough')
    expect(password.status).toBe(403)
    expect(await errorOf(password)).toMatchObject({ code: 'forbidden', reason: 'blocked' })
    expect(password.headers.getSetCookie().some((line) => /session_token=[^;]+/.test(line))).toBe(false)
    // a wrong password says nothing about the block
    expect(await errorOf(await app.signIn('maya@x.io', 'not-the-password'))).toMatchObject({ reason: 'bad_credentials' })

    expect(await providerSignIn('github')).toEqual({ path: '/welcome', error: 'BANNED_USER', signedIn: false })
    expect(await sessionsOf(maya.id)).toBe(0)
    expect((await listAccounts(owner.cookie)).map((a) => [a.userId, a.blocked])).toEqual([
      [maya.id, true],
      [owner.id, false],
    ])

    expect((await unblock(maya.id, owner.cookie)).status).toBe(204)
    expect((await app.signIn('maya@x.io', 'longenough')).status).toBe(200)
    expect(await providerSignIn('github')).toEqual({ path: '/after', error: null, signedIn: true })
    expect((await listAccounts(owner.cookie)).every((a) => !a.blocked)).toBe(true)
  })

  it.each(SOCIAL_PROVIDERS)('blocks a %s-only account', async (provider) => {
    const owner = await passwordAccount('Owner Person', 'owner@x.io')
    fakeProvider(provider, OMAR)
    await socialFlow(app, provider, JOIN)
    const [omar] = await db().select().from(user).where(eq(user.email, OMAR.email))
    expect((await block(omar!.id, owner.cookie)).status).toBe(204)
    expect(await providerSignIn(provider)).toEqual({ path: '/welcome', error: 'BANNED_USER', signedIn: false })
    expect(await sessionsOf(omar!.id)).toBe(0)
  })

  it('unblock does not bring back a session written just after the block', async () => {
    const { owner, maya } = await cast()
    // Blocked, with a session still in the database: what a sign-in racing the block leaves behind.
    await db().update(user).set({ banned: true }).where(eq(user.id, maya.id))
    expect(await sessionsOf(maya.id)).toBe(1)

    expect((await unblock(maya.id, owner.cookie)).status).toBe(204)
    expect(await sessionsOf(maya.id)).toBe(0)
    expect((await app.dataFetch('/api/data/me', { cookie: maya.cookie })).status).toBe(401)
    expect(await sessionsOf(owner.id)).toBe(1)
  })

  it('unblocking someone who is not blocked leaves them signed in, oneself included', async () => {
    const { owner, maya } = await cast()
    expect((await unblock(maya.id, owner.cookie)).status).toBe(204)
    expect((await unblock(owner.id, owner.cookie)).status).toBe(204)
    expect((await app.dataFetch('/api/data/me', { cookie: maya.cookie })).status).toBe(200)
    expect((await app.dataFetch('/api/data/me', { cookie: owner.cookie })).status).toBe(200)
  })

  it('refuses a member (403) and a visitor (401); nothing changes', async () => {
    const { owner, maya } = await cast()
    expect((await block(owner.id, maya.cookie)).status).toBe(403)
    expect((await block(maya.id)).status).toBe(401)
    expect((await db().select().from(user)).some((u) => u.banned)).toBe(false)
    expect(await sessionsOf(owner.id)).toBe(1)

    await block(maya.id, owner.cookie)
    const other = await passwordAccount('Dana Levi', 'dana@x.io')
    const res = await unblock(maya.id, other.cookie)
    expect(res.status).toBe(403)
    expect((await errorOf(res)).code).toBe('forbidden')
    expect((await unblock(maya.id)).status).toBe(401)
    expect((await app.signIn('maya@x.io', 'longenough')).status).toBe(403)
  })

  it('refuses an admin blocking themselves', async () => {
    const { owner } = await cast()
    const res = await block(owner.id, owner.cookie)
    expect(res.status).toBe(403)
    expect((await errorOf(res)).code).toBe('forbidden')
    expect((await app.dataFetch('/api/data/me', { cookie: owner.cookie })).status).toBe(200)
    expect((await db().select().from(user)).some((u) => u.banned)).toBe(false)
  })

  it('answers 404 for a seed person or an unknown id', async () => {
    await seed(db(), NOW)
    const { owner } = await cast()
    for (const id of [U.maya, 'nobody']) {
      expect((await block(id, owner.cookie)).status).toBe(404)
      expect((await unblock(id, owner.cookie)).status).toBe(404)
    }
    expect((await db().select().from(user)).some((u) => u.banned)).toBe(false)
  })

  it('refuses a cross-origin block', async () => {
    const { owner, maya } = await cast()
    const res = await app.dataFetch(`/api/data/admin/accounts/${maya.id}/block`, { method: 'POST', cookie: owner.cookie, origin: 'https://evil.test' })
    expect(res.status).toBe(403)
    expect((await app.dataFetch('/api/data/me', { cookie: maya.cookie })).status).toBe(200)
  })

})

describe('a session that survived a block (a sign-in racing it)', () => {
  /** A member whose account is banned while a session of theirs is still in the database. */
  async function survivor() {
    const maya = await passwordAccount('Maya Rosen', 'maya@x.io')
    await db().update(user).set({ banned: true }).where(eq(user.id, maya.id))
    expect(await sessionsOf(maya.id)).toBe(1)
    return maya
  }

  it('gets no data, and is deleted', async () => {
    const maya = await survivor()
    expect((await app.dataFetch('/api/data/me', { cookie: maya.cookie })).status).toBe(401)
    expect(await sessionsOf(maya.id)).toBe(0)
  })

  it('is not a session to get-session, which clears the cookie and deletes it', async () => {
    const maya = await survivor()
    const res = await app.authFetch('/api/auth/get-session', { cookie: maya.cookie })
    expect(res.status).toBe(200)
    expect(await res.json()).toBeNull()
    expect(res.headers.getSetCookie().join('\n')).toMatch(/session_token=;[^\n]*Max-Age=0/i)
    expect(await sessionsOf(maya.id)).toBe(0)
  })

  const NEW_PASSWORD = { body: { currentPassword: 'longenough', newPassword: 'brand-new-pass' } }

  it.each([
    ['link-social', '/api/auth/link-social', { body: { provider: 'github', callbackURL: '/after' } }],
    ['list-accounts', '/api/auth/list-accounts', {}],
    ['change-password', '/api/auth/change-password', NEW_PASSWORD],
    // the shape a path-rewriting platform delivers
    ['change-password through the rewrite', '/api/auth?__path=change-password', NEW_PASSWORD],
  ])('is refused by %s, and is deleted', async (_label, url, call) => {
    const maya = await survivor()
    const [before] = await db().select().from(account).where(eq(account.userId, maya.id))
    const res = await app.authFetch(url, { cookie: maya.cookie, ...call })
    expect(res.status).toBe(403)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await errorOf(res)).toMatchObject({ code: 'forbidden', reason: 'blocked' })
    expect(await sessionsOf(maya.id)).toBe(0)
    expect(await db().select().from(account).where(eq(account.userId, maya.id))).toEqual([before])
    expect(await db().select().from(verification)).toHaveLength(0)
  })

  it('does not stop get-session from renewing the cookie of someone who is not blocked', async () => {
    const maya = await passwordAccount('Maya Rosen', 'maya@x.io')
    // a session old enough to be renewed
    await db().update(session).set({ expiresAt: new Date(Date.now() + 60 * 60 * 1000) })
    const res = await app.authFetch('/api/auth/get-session', { cookie: maya.cookie })
    expect(await res.json()).toMatchObject({ user: { id: maya.id } })
    expect(res.headers.getSetCookie().join('\n')).toMatch(/session_token=[^;]+;[^\n]*Max-Age=[1-9]/i)
  })
})

describe('live connections (RC.9)', () => {
  it('a block closes the person connections with 4003, a reset with 4001, and a refused call closes nothing', async () => {
    const rec = recordingPublisher()
    const live = createTestApp(handle.db, { hub: () => ({ ...rec, onlineFriends: async () => [], isMember: async () => true }) })
    const owner = cookieOf(await live.signUpVerified({ name: 'Owner Person', email: 'owner@x.io' }))
    const mayaRes = await live.signUp({ name: 'Maya Rosen', email: 'maya@x.io' })
    const maya = { id: (await body<{ user: { id: string } }>(mayaRes)).user.id, cookie: cookieOf(mayaRes) }
    const call = (path: string, cookie: string, payload?: unknown) => live.dataFetch(path, { method: 'POST', cookie, ...(payload ? { body: payload } : {}) })

    // a member is refused, so nothing closes
    expect((await call(`/api/data/admin/accounts/${maya.id}/block`, maya.cookie)).status).toBe(403)
    expect((await call(`/api/data/admin/accounts/${maya.id}/password`, maya.cookie, { newPassword: 'brand-new-pass' })).status).toBe(403)
    expect(rec.calls).toEqual([])

    expect((await call(`/api/data/admin/accounts/${maya.id}/password`, owner, { newPassword: 'brand-new-pass' })).status).toBe(204)
    // twice: right after the first round of ended sessions, and again after the second (a provider sign-in in between)
    const close = { op: 'closeUser', userId: maya.id, code: WS_CLOSE.sessionEnded }
    expect(rec.calls).toEqual([close, close])
    rec.calls.length = 0

    expect((await call(`/api/data/admin/accounts/${maya.id}/block`, owner)).status).toBe(204)
    expect(rec.calls).toEqual([{ op: 'closeUser', userId: maya.id, code: WS_CLOSE.blocked }])
    rec.calls.length = 0

    expect((await call(`/api/data/admin/accounts/${maya.id}/unblock`, owner)).status).toBe(204)
    expect(rec.calls).toEqual([])
  })

  it('a reset that fails after the new password is set has already closed the connections (RC.9)', async () => {
    const rec = recordingPublisher()
    const live = createTestApp(handle.db, { hub: () => ({ ...rec, onlineFriends: async () => [], isMember: async () => true }) })
    const owner = cookieOf(await live.signUpVerified({ name: 'Owner Person', email: 'owner@x.io' }))
    const mayaRes = await live.signUp({ name: 'Maya Rosen', email: 'maya@x.io' })
    const mayaId = (await body<{ user: { id: string } }>(mayaRes)).user.id
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const failing = vi.spyOn(handle.db, 'transaction').mockRejectedValue(new Error('boom'))
    const res = await live.dataFetch(`/api/data/admin/accounts/${mayaId}/password`, { method: 'POST', cookie: owner, body: { newPassword: 'brand-new-pass' } })
    failing.mockRestore()
    expect(res.status).toBe(500)
    expect(rec.calls).toEqual([{ op: 'closeUser', userId: mayaId, code: WS_CLOSE.sessionEnded }])
    vi.restoreAllMocks()
  })
})
