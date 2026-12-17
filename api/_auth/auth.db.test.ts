import { eq, like } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SessionInfo } from '../../shared/data-api.ts'
import { account, alertPrefs, friendRequests, friendships, profiles, rateLimit, session, user } from '../_db/schema.ts'
import { seed } from '../_db/seed/index.ts'
import { createTestDb, resetTestDb } from '../_test/db.ts'
import { fakeProvider, socialFlow, TEST_OAUTH } from '../_test/oauth.ts'
import { cookieOf, createTestApp, type TestApp } from '../_test/request.ts'
import { WS_CLOSE } from '../../shared/rules/realtime.ts'
import { recordingPublisher } from '../_realtime/publisher.ts'
import { SESSION_MAX_IDLE_MS, SESSION_REFRESH_MS } from '../../shared/rules/session.ts'
import { RATE_LIMIT_RULES } from './auth.ts'
import * as lockout from './lockout.ts'
import { findSession, getSessionUser, requireAdmin, requireMember, requireSession, withSession } from './session.ts'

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
const userCount = async () => (await db().select().from(user)).length
const NOW = new Date('2026-12-07T12:00:00.000Z')

describe('session lifetime (SPEC §6.1, AU.1)', () => {
  const signedUp = async () => {
    const res = await app.signUp({ name: 'Maya Rosen', email: 'maya@x.io', password: 'longenough', inviteCode: 'cohort-7' })
    expect(res.status).toBe(200)
    return cookieOf(res)
  }
  const sessionRow = async () => (await db().select().from(session))[0]!

  it('gives a new session 24 h from now, and a cookie of the same length', async () => {
    const before = Date.now()
    const res = await app.signUp({ name: 'Maya Rosen', email: 'maya@x.io', password: 'longenough', inviteCode: 'cohort-7' })
    const row = await sessionRow()
    expect(row.expiresAt.getTime() - before).toBeGreaterThanOrEqual(SESSION_MAX_IDLE_MS - 5_000)
    expect(row.expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(SESSION_MAX_IDLE_MS)
    const line = res.headers.getSetCookie().find((l) => l.includes('session_token'))!
    expect(line).toMatch(new RegExp(`Max-Age=${SESSION_MAX_IDLE_MS / 1000}\\b`, 'i'))
  })

  it('moves the expiry forward when get-session reads it more than the refresh age after its last update', async () => {
    const cookie = await signedUp()
    const stale = new Date(Date.now() - SESSION_REFRESH_MS - 60_000)
    await db().update(session).set({ updatedAt: stale, expiresAt: new Date(stale.getTime() + SESSION_MAX_IDLE_MS) })
    const old = (await sessionRow()).expiresAt.getTime()
    const read = await app.authFetch('/api/auth/get-session', { cookie })
    expect(read.status).toBe(200)
    expect((await sessionRow()).expiresAt.getTime()).toBeGreaterThan(old)
    expect((await sessionRow()).expiresAt.getTime() - Date.now()).toBeGreaterThan(SESSION_MAX_IDLE_MS - 60_000)
  })

  it('does not move it for a data-route read (getSessionUser), so polling never keeps a session alive', async () => {
    const cookie = await signedUp()
    const stale = new Date(Date.now() - SESSION_REFRESH_MS - 60_000)
    await db().update(session).set({ updatedAt: stale, expiresAt: new Date(stale.getTime() + SESSION_MAX_IDLE_MS) })
    const old = (await sessionRow()).expiresAt.getTime()
    const me = await getSessionUser(new Request('http://localhost/x', { headers: { cookie } }), app.auth)
    expect(me).not.toBeNull()
    expect((await sessionRow()).expiresAt.getTime()).toBe(old)
  })

  it("does not move it for the socket's own check (disableRefresh), so a socket never keeps a session alive", async () => {
    const cookie = await signedUp()
    const stale = new Date(Date.now() - SESSION_REFRESH_MS - 60_000)
    await db().update(session).set({ updatedAt: stale, expiresAt: new Date(stale.getTime() + SESSION_MAX_IDLE_MS) })
    const old = (await sessionRow()).expiresAt.getTime()
    await findSession(new Headers({ cookie }), app.auth, { disableRefresh: true })
    expect((await sessionRow()).expiresAt.getTime()).toBe(old)
  })

  it('does not move it when the session was updated within the refresh age', async () => {
    const cookie = await signedUp()
    const before = (await sessionRow()).expiresAt.getTime()
    await app.authFetch('/api/auth/get-session', { cookie })
    expect((await sessionRow()).expiresAt.getTime()).toBe(before)
  })

  it('refuses a session unused for more than 24 h', async () => {
    const cookie = await signedUp()
    await db().update(session).set({ expiresAt: new Date(Date.now() - 1000) })
    const read = await app.authFetch('/api/auth/get-session', { cookie })
    expect(await body(read)).toBeNull()
  })
})

describe('sign-up', () => {
  it('creates the account, a session cookie, a profile, alert prefs and a hashed password', async () => {
    const res = await app.signUp({ name: 'Maya Rosen', email: 'maya@x.io', password: 'longenough', inviteCode: ' cohort-7 ' })
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')

    const sessionCookie = res.headers.getSetCookie().find((line) => line.includes('session_token'))!
    expect(sessionCookie).toMatch(/HttpOnly/i)
    expect(sessionCookie).toMatch(/SameSite=Lax/i)
    expect(sessionCookie).toMatch(/Path=\//i)
    expect(sessionCookie).not.toMatch(/;\s*Secure/i) // http://localhost

    const [row] = await db().select().from(user).where(eq(user.email, 'maya@x.io'))
    expect(row?.id).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/) // our ULID helper made the id
    const [profile] = await db().select().from(profiles).where(eq(profiles.userId, row!.id))
    expect(profile).toMatchObject({ handle: 'maya-rosen', onboardedAt: null, isSeed: false, locale: 'en' })
    const [prefs] = await db().select().from(alertPrefs).where(eq(alertPrefs.userId, row!.id))
    expect(prefs).toMatchObject({ like: true, comment: true, friendRequest: true, friendAccept: true, friendPost: true })

    const [credential] = await db().select().from(account).where(eq(account.userId, row!.id))
    expect(credential!.providerId).toBe('credential')
    expect(credential!.password).toBeTruthy()
    expect(credential!.password).not.toBe('longenough')
    expect(credential!.password).not.toContain('longenough')
    expect(row!.role).toBe('user')
  })

  it('marks the cookie Secure (and __Secure- prefixed) when the public origin is https', async () => {
    const secure = createTestApp(db(), { env: { authUrl: 'https://app.test' } })
    // The app's own origin is the only one allowed to write.
    const res = await secure.authFetch('/api/auth/sign-up/email', {
      origin: 'https://app.test',
      body: { name: 'Maya Rosen', email: 'maya@x.io', password: 'longenough', inviteCode: 'Cohort-7' },
    })
    expect(res.status).toBe(200)
    const line = res.headers.getSetCookie().find((l) => l.includes('session_token'))!
    expect(line).toMatch(/^__Secure-/)
    expect(line).toMatch(/;\s*Secure/i)
    expect(line).toMatch(/HttpOnly/i)
    expect(line).toMatch(/SameSite=Lax/i)
  })

  it.each([['wrong'], [''], ['   '], [undefined], [42]])('refuses the invite code %j: 403 bad_invite and no user row', async (inviteCode) => {
    const res = await app.signUp({ inviteCode })
    expect(res.status).toBe(403)
    const error = await errorOf(res)
    expect(error).toMatchObject({ code: 'forbidden', reason: 'bad_invite' })
    expect(JSON.stringify(error)).not.toMatch(/cohort/i)
    expect(await userCount()).toBe(0)
    expect(res.headers.getSetCookie()).toEqual([])
  })

  it('refuses every sign-up when no invite code is configured, and a rotated-out code', async () => {
    const closed = createTestApp(db(), { env: { inviteCode: undefined } })
    expect((await closed.signUp({ inviteCode: 'Cohort-7' })).status).toBe(403)
    expect((await closed.signUp({ inviteCode: '' })).status).toBe(403)
    expect((await closed.signUp({ inviteCode: undefined })).status).toBe(403)

    const rotated = createTestApp(db(), { env: { inviteCode: 'cohort-8' } })
    const old = await rotated.signUp({ inviteCode: 'cohort-7' })
    expect(old.status).toBe(403)
    expect((await errorOf(old)).reason).toBe('bad_invite')
    expect(await userCount()).toBe(0)
    expect((await rotated.signUp({ inviteCode: 'COHORT-8' })).status).toBe(200)
  })

  it('refuses a 7-character password with weak_password', async () => {
    const res = await app.signUp({ password: '1234567' })
    expect(res.status).toBe(400)
    expect(await errorOf(res)).toMatchObject({ code: 'invalid_input', reason: 'weak_password' })
    expect(await userCount()).toBe(0)
    expect((await app.signUp({ password: 'x'.repeat(129) })).status).toBe(400)
  })

  it.each([[''], ['   '], ['\n\t '], ['x'.repeat(61)], ['😀'.repeat(61)], [42], [null]])('refuses the name %j with 400 invalid_input and writes nothing', async (name) => {
    const res = await app.signUp({}, { body: { name } })
    expect(res.status).toBe(400)
    expect((await errorOf(res)).code).toBe('invalid_input')
    expect(await userCount()).toBe(0)
    expect(res.headers.getSetCookie()).toEqual([])
  })

  it('refuses a missing name', async () => {
    const res = await app.authFetch('/api/auth/sign-up/email', { body: { email: 'maya@x.io', password: 'longenough', inviteCode: 'Cohort-7' } })
    expect(res.status).toBe(400)
    expect(await userCount()).toBe(0)
  })

  it('stores the name trimmed and accepts 60 code points (emoji count once)', async () => {
    expect((await app.signUp({ name: '  Maya Rosen  ' })).status).toBe(200)
    expect((await db().select().from(user))[0]!.name).toBe('Maya Rosen')
    expect((await app.signUp({ email: 'e@x.io', name: '😀'.repeat(60) })).status).toBe(200)
    expect((await app.signUp({ email: 'h@x.io', name: 'א'.repeat(60) })).status).toBe(200)
  })

  it('checks the invite code before the name, so a wrong code learns nothing about the name rule', async () => {
    const res = await app.signUp({ inviteCode: 'wrong' }, { body: { name: '' } })
    expect(res.status).toBe(403)
  })

  it('refuses a non-empty image (there are no profile pictures) and ignores an empty one', async () => {
    const res = await app.signUp({}, { body: { image: 'https://x.test/me.png' } })
    expect(res.status).toBe(400)
    expect(await userCount()).toBe(0)
    expect((await app.signUp({}, { body: { image: 42 } })).status).toBe(400)
    expect((await app.signUp({ email: 'ok@x.io' }, { body: { image: '' } })).status).toBe(200)
    expect((await db().select().from(user))[0]!.image).toBeNull()
  })

  it('answers email_taken for a second sign-up with the same email', async () => {
    expect((await app.signUp()).status).toBe(200)
    const again = await app.signUp({ email: 'MAYA@x.io', name: 'Someone Else' })
    expect(again.status).toBe(409)
    expect(await errorOf(again)).toMatchObject({ code: 'conflict', reason: 'email_taken' })
    expect(await userCount()).toBe(1)
  })

  it('creates exactly one user when the same email signs up twice at once', async () => {
    const results = await Promise.all([app.signUp({ email: 'twin@x.io' }), app.signUp({ email: 'twin@x.io' })])
    expect(results.map((r) => r.status).sort()).toEqual([200, 409])
    const loser = results.find((r) => r.status === 409)!
    expect(await errorOf(loser)).toMatchObject({ reason: 'email_taken' })
    expect(await userCount()).toBe(1)
    expect((await db().select().from(profiles)).length).toBe(1)
  })

  it('gives two people named Maya Rosen at once distinct handles', async () => {
    const results = await Promise.all([
      app.signUp({ name: 'Maya Rosen', email: 'a@x.io' }),
      app.signUp({ name: 'Maya Rosen', email: 'b@x.io' }),
    ])
    expect(results.map((r) => r.status)).toEqual([200, 200])
    const handles = (await db().select({ handle: profiles.handle }).from(profiles)).map((r) => r.handle).sort()
    expect(handles).toEqual(['maya-rosen', 'maya-rosen-2'])
  })

  it('rejects a cross-origin sign-up before touching anything', async () => {
    const res = await app.signUp({}, { origin: 'https://evil.test' })
    expect(res.status).toBe(403)
    expect((await errorOf(res)).reason).toBe('bad_origin')
    expect((await app.signUp({}, { origin: null })).status).toBe(403)
    expect(await userCount()).toBe(0)
  })
})

describe('welcome package', () => {
  it('after seed(): 4 friends and 1 incoming pending request', async () => {
    await seed(db(), NOW)
    const res = await app.signUp()
    expect(res.status).toBe(200)
    const [me] = await db().select().from(user).where(eq(user.email, 'maya@x.io'))
    const mine = (await db().select().from(friendships)).filter((f) => f.userA === me!.id || f.userB === me!.id)
    expect(mine).toHaveLength(4)
    const requests = await db().select().from(friendRequests).where(eq(friendRequests.toId, me!.id))
    expect(requests).toHaveLength(1)
    expect(requests[0]).toMatchObject({ status: 'pending', isSeed: true })
  })

  it('on an unseeded database sign-up still succeeds', async () => {
    const res = await app.signUp()
    expect(res.status).toBe(200)
    expect(await db().select().from(friendships)).toHaveLength(0)
    expect(await db().select().from(profiles)).toHaveLength(1)
  })

  it('a profile setup failure keeps nothing half-made, does not fail sign-up, and the next /me repairs it', async () => {
    await seed(db(), NOW)
    let broken = true
    const flaky = createTestApp(db(), { now: () => (broken ? new Date(Number.NaN) : new Date()) })
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await flaky.signUp({ name: 'Zed Quartz', email: 'zed@x.io' })
    expect(res.status).toBe(200) // the account exists and is signed in
    expect(error.mock.calls.flat().join(' ')).toContain('profile setup failed')
    error.mockRestore()
    // The welcome insert failed after the profile and prefs inserts: the transaction left nothing behind.
    expect(await db().select().from(profiles).where(eq(profiles.isSeed, false))).toHaveLength(0)
    expect(await db().select().from(alertPrefs)).toHaveLength(0)

    broken = false
    const me = await flaky.dataFetch('/api/data/me', { cookie: cookieOf(res) })
    expect(me.status).toBe(200)
    const info = (await body<{ data: SessionInfo }>(me)).data
    expect(info.user.handle).toBe('zed-quartz')
    expect(info.onboarded).toBe(false)
    expect(await db().select().from(alertPrefs)).toHaveLength(1)
    const requests = await db().select().from(friendRequests).where(eq(friendRequests.toId, info.user.id))
    expect(requests).toHaveLength(1)
  })
})

describe('roles', () => {
  const roleOf = async (cookie: string) => (await body<{ data: SessionInfo }>(await app.dataFetch('/api/data/me', { cookie }))).data.user.role
  const storedRole = async (email: string) => (await db().select().from(user).where(eq(user.email, email)))[0]!.role
  const setVerified = (email: string, emailVerified: boolean) => db().update(user).set({ emailVerified }).where(eq(user.email, email))

  it('an email sign-up with an ADMIN_EMAILS address is a plain member: the address is not proven (SEC.1)', async () => {
    const res = await app.signUp({ email: 'Owner@X.io', name: 'Owner Person' })
    expect(res.status).toBe(200)
    expect(await roleOf(cookieOf(res))).toBe('member')
    expect(await storedRole('owner@x.io')).toBe('user')
    // signing in again does not promote it either
    const again = await app.signIn('owner@x.io', 'longenough')
    expect(await roleOf(cookieOf(again))).toBe('member')
    expect(await storedRole('owner@x.io')).toBe('user')
  })

  it('a verified ADMIN_EMAILS address is promoted at the next sign-in, and demoted when the list or the proof goes', async () => {
    await app.signUp({ email: 'owner@x.io', name: 'Owner Person' })
    await setVerified('owner@x.io', true)
    const promoted = await app.signIn('owner@x.io', 'longenough')
    expect(await roleOf(cookieOf(promoted))).toBe('admin')
    expect(await storedRole('owner@x.io')).toBe('admin') // a single role, never a list

    // off the list: demoted
    const offList = createTestApp(db(), { env: { adminEmails: [] } })
    expect(await roleOf(cookieOf(await offList.signIn('owner@x.io', 'longenough')))).toBe('member')
    expect(await storedRole('owner@x.io')).toBe('user')

    // back on the list: promoted again
    expect(await roleOf(cookieOf(await app.signIn('owner@x.io', 'longenough')))).toBe('admin')

    // the email stops being verified (an admin password reset does this): demoted at the next sign-in
    await setVerified('owner@x.io', false)
    expect(await roleOf(cookieOf(await app.signIn('owner@x.io', 'longenough')))).toBe('member')
    expect(await storedRole('owner@x.io')).toBe('user')
  })

  it('a live session of an admin whose email is not verified is not admin on the next request (an account made under the old rule)', async () => {
    const res = await app.signUp({ email: 'owner@x.io', name: 'Owner Person' })
    const cookie = cookieOf(res)
    await db().update(user).set({ role: 'admin' }).where(eq(user.email, 'owner@x.io')) // what the old code stored
    expect(await roleOf(cookie)).toBe('member')
    expect((await app.dataFetch('/api/data/admin/accounts', { cookie })).status).toBe(403)
    await setVerified('owner@x.io', true)
    expect(await roleOf(cookie)).toBe('admin')
  })

  it('an owner who signed up with email becomes admin by connecting Google with the same address and signing in with it', async () => {
    const social = createTestApp(db(), { env: { oauth: TEST_OAUTH } })
    const res = await social.signUp({ email: 'owner@x.io', name: 'Owner Person' })
    const cookie = cookieOf(res)
    fakeProvider('google', { id: '77', email: 'owner@x.io' })
    const connected = await socialFlow(social, 'google', { path: '/link-social', cookie })
    expect(connected.callback!.headers.get('location')).toBe('/after')
    // connecting alone proves nothing the library trusts
    expect((await db().select().from(user))[0]).toMatchObject({ emailVerified: false, role: 'user' })

    const signedIn = (await socialFlow(social, 'google')).callback!
    expect(signedIn.headers.get('location')).toBe('/after')
    expect((await db().select().from(user))[0]).toMatchObject({ emailVerified: true, role: 'admin' })
    expect(await roleOf(cookieOf(signedIn))).toBe('admin')
  })

  it('a provider sign-up with a verified ADMIN_EMAILS address is an admin at once', async () => {
    const social = createTestApp(db(), { env: { oauth: TEST_OAUTH } })
    fakeProvider('github', { id: '1', email: 'Owner@X.io', name: 'Owner Person' })
    const { callback } = await socialFlow(social, 'github', { requestSignUp: true, inviteCode: 'Cohort-7' })
    expect(await roleOf(cookieOf(callback!))).toBe('admin')
  })
})

describe('sign-in, rate limits and logging', () => {
  it('answers 401 bad_credentials for a wrong password or unknown email', async () => {
    await app.signUp()
    const wrong = await app.signIn('maya@x.io', 'not-the-password')
    expect(wrong.status).toBe(401)
    expect(await errorOf(wrong)).toMatchObject({ code: 'unauthenticated', reason: 'bad_credentials' })
    expect((await app.signIn('nobody@x.io', 'not-the-password')).status).toBe(401)
  })

  it('limits sign-in to 20 per minute per IP: the 21st is 429 with Retry-After; another IP is unaffected', async () => {
    await app.signUp()
    // Bodies without an email fail validation at once; the limiter counts them all the same.
    for (let i = 0; i < 20; i++) expect((await app.authFetch('/api/auth/sign-in/email', { body: {}, ip: '203.0.113.9' })).status).toBe(400)
    const next = await app.signIn('maya@x.io', 'longenough', { ip: '203.0.113.9' })
    expect(next.status).toBe(429)
    expect((await errorOf(next)).code).toBe('rate_limited')
    expect(Number(next.headers.get('retry-after'))).toBeGreaterThan(0)
    expect((await app.signIn('maya@x.io', 'longenough', { ip: '203.0.113.10' })).status).toBe(200)
  })

  it('limits sign-up to 200 per hour per IP, keyed by x-real-ip and not by a forged x-forwarded-for', async () => {
    // A good code with an empty name is refused cheaply and is no wrong guess, but the limiter counts it.
    const attempt = (i: number) =>
      app.signUp({}, { body: { name: '' }, ip: '203.0.113.7', headers: { 'x-forwarded-for': `9.9.9.${i % 250}` } })
    for (let i = 0; i < 200; i++) expect((await attempt(i)).status).toBe(400)
    const next = await app.signUp({ email: 'p@x.io' }, { ip: '203.0.113.7', headers: { 'x-forwarded-for': '9.9.9.251' } })
    expect(next.status).toBe(429)
    expect(await userCount()).toBe(0)
    expect((await app.signUp({ email: 'p@x.io' }, { ip: '203.0.113.8' })).status).toBe(200)
  }, 45_000)

  it('refuses the 31st sign-up after 30 wrong invite codes in an hour from one IP, even with the right code', async () => {
    for (let i = 0; i < 30; i++) expect((await app.signUp({ inviteCode: 'wrong' }, { ip: '203.0.113.30' })).status).toBe(403)
    const next = await app.signUp({}, { ip: '203.0.113.30' })
    expect(next.status).toBe(429)
    expect(Number(next.headers.get('retry-after'))).toBeGreaterThan(60)
    expect(await userCount()).toBe(0)
  }, 45_000)

  it('lets a class on one address load the session: 600 get-session calls in a row, then 429', async () => {
    const ip = '203.0.113.40'
    const load = () => app.authFetch('/api/auth/get-session', { ip })
    // Well over the library's own default of 100 per 10 seconds.
    for (let i = 0; i < 150; i++) expect((await load()).status).toBe(200)
    // The rest of the 600 are written into the counter rather than sent.
    await db().update(rateLimit).set({ count: 599, lastRequest: Date.now() }).where(like(rateLimit.key, '%get-session'))
    expect((await load()).status).toBe(200)
    expect((await load()).status).toBe(429)
    expect((await app.authFetch('/api/auth/get-session', { ip: '203.0.113.41' })).status).toBe(200)
  }, 45_000)

  it('prefers x-real-ip over x-vercel-forwarded-for', async () => {
    for (let i = 0; i < 20; i++) await app.authFetch('/api/auth/sign-in/email', { body: {}, ip: '203.0.113.20', headers: { 'x-vercel-forwarded-for': `198.51.100.${i}` } })
    const next = await app.authFetch('/api/auth/sign-in/email', { body: {}, ip: '203.0.113.20', headers: { 'x-vercel-forwarded-for': '198.51.100.250' } })
    expect(next.status).toBe(429)
    // x-vercel-forwarded-for alone is used when x-real-ip is missing
    const only = (n: number) => app.authFetch('/api/auth/sign-in/email', { body: {}, headers: { 'x-vercel-forwarded-for': `198.51.100.${n}` } })
    for (let i = 0; i < 20; i++) expect((await only(77)).status).toBe(400)
    expect((await only(77)).status).toBe(429)
    expect((await only(78)).status).toBe(400)
  })

  it('with no trusted IP header every caller shares one bucket per path, which allows 10 times the limit', async () => {
    const attempt = () => app.authFetch('/api/auth/sign-in/email', { body: {} })
    for (let i = 0; i < 200; i++) expect((await attempt()).status).toBe(400)
    expect((await attempt()).status).toBe(429)
  }, 45_000) // hundreds of scrypt hashes: slow when the machine is busy

  it('locks an email out after 5 failed sign-ins in 15 minutes (429 before the password is checked); others are unaffected', async () => {
    await app.signUp()
    await app.signUp({ email: 'omar@x.io', name: 'Omar Haddad', password: 'omars-password' })
    for (let i = 0; i < 5; i++) expect((await app.signIn('Maya@X.io', 'wrong-password')).status).toBe(401)
    // the 6th is refused even with the right password, and its case does not matter
    const locked = await app.signIn(' maya@x.io ', 'longenough')
    expect(locked.status).toBe(429)
    expect(await errorOf(locked)).toMatchObject({ code: 'rate_limited' })
    expect(Number(locked.headers.get('retry-after'))).toBeGreaterThan(0)
    expect(locked.headers.getSetCookie()).toEqual([])
    // another email from the same IP still signs in, and its success changes nobody's counter
    expect((await app.signIn('omar@x.io', 'omars-password')).status).toBe(200)
    expect((await app.signIn('maya@x.io', 'longenough')).status).toBe(429)
    // the counter is namespaced, hashed, and never holds the address
    const keys = (await db().select().from(rateLimit)).map((r) => r.key)
    expect(keys.filter((k) => k.startsWith('signin-fail:'))).toEqual([lockout.failureKey('maya@x.io')])
    expect(keys.join(' ')).not.toContain('maya')
  })

  it('counts only failures: successes never lock anyone, and an expired window starts over', async () => {
    await app.signUp()
    for (let i = 0; i < 8; i++) expect((await app.signIn('maya@x.io', 'longenough')).status).toBe(200)
    expect((await db().select().from(rateLimit)).filter((r) => r.key.startsWith('signin-fail:'))).toHaveLength(0)
    for (let i = 0; i < 5; i++) await app.signIn('maya@x.io', 'wrong-password')
    expect((await app.signIn('maya@x.io', 'longenough')).status).toBe(429)
    await db().update(rateLimit).set({ lastRequest: Date.now() - 16 * 60 * 1000 }).where(eq(rateLimit.key, lockout.failureKey('maya@x.io')))
    expect((await app.signIn('maya@x.io', 'longenough')).status).toBe(200)
    expect((await app.signIn('maya@x.io', 'wrong-password')).status).toBe(401)
    expect((await db().select().from(rateLimit).where(eq(rateLimit.key, lockout.failureKey('maya@x.io'))))[0]!.count).toBe(1)
  })

  it('writes no password, hash or email to console.* on failed sign-ins and sign-ups, including a same-email race', async () => {
    await app.signUp()
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) => vi.spyOn(console, level).mockImplementation(() => {}))
    try {
      await app.signIn('maya@x.io', 'hunter2-secret-pw')
      await app.signIn('nobody@x.io', 'hunter2-secret-pw')
      await app.signUp({ email: 'maya@x.io', password: 'hunter2-secret-pw' })
      await app.signUp({ email: 'new@x.io', password: 'hunter2-secret-pw', inviteCode: 'wrong' })
      // two sign-ups for one new email at once: the loser fails in the database (FAILED_TO_CREATE_USER)
      const race = await Promise.all([
        app.signUp({ email: 'racer@x.io', name: 'Race Runner', password: 'hunter2-secret-pw' }),
        app.signUp({ email: 'racer@x.io', name: 'Race Runner', password: 'hunter2-secret-pw' }),
      ])
      expect(race.map((r) => r.status).sort()).toEqual([200, 409])
      const [racer] = await db().select().from(user).where(eq(user.email, 'racer@x.io'))
      const [credential] = await db().select().from(account).where(eq(account.userId, racer!.id))
      const printed = spies
        .flatMap((spy) => spy.mock.calls)
        .map((args) => args.map((a) => (a instanceof Error ? `${a.name} ${a.message} ${a.stack}` : typeof a === 'string' ? a : JSON.stringify(a))).join(' '))
        .join('\n')
      expect(printed).not.toContain('hunter2-secret-pw')
      expect(printed).not.toContain(credential!.password!)
      expect(printed).not.toContain('racer@x.io')
      expect(printed).not.toContain('maya@x.io')
      expect(printed).not.toContain('nobody@x.io')
    } finally {
      for (const spy of spies) spy.mockRestore()
    }
  })
})

// The library and lockout.ts share the `rate_limit` table, and the library deletes rows it takes to be expired.
describe("the library's clean-up of old counters", () => {
  const IP = '203.0.113.50'
  const FIVE_MINUTES = 5 * 60 * 1000

  /** Any library counter that starts over sets off the clean-up: here get-session, quiet for 11 seconds. */
  async function cleanUp() {
    const load = () => app.authFetch('/api/auth/get-session', { ip: '203.0.113.60' })
    expect((await load()).status).toBe(200)
    await db().update(rateLimit).set({ lastRequest: Date.now() - 11_000 }).where(like(rateLimit.key, '%get-session'))
    expect((await load()).status).toBe(200)
  }

  it('leaves 30 wrong invite codes counted for their hour', async () => {
    for (let i = 0; i < 30; i++) expect((await app.signUp({ inviteCode: 'wrong' }, { ip: IP })).status).toBe(403)
    await db().update(rateLimit).set({ lastRequest: Date.now() - FIVE_MINUTES }).where(like(rateLimit.key, 'invite-fail:%'))
    await cleanUp()
    expect((await app.signUp({}, { ip: IP })).status).toBe(429)
    expect(await userCount()).toBe(0)
  }, 45_000)

  it('leaves an email locked for its 15 minutes', async () => {
    await app.signUp()
    for (let i = 0; i < 5; i++) expect((await app.signIn('maya@x.io', 'wrong-password')).status).toBe(401)
    await db().update(rateLimit).set({ lastRequest: Date.now() - FIVE_MINUTES }).where(eq(rateLimit.key, lockout.failureKey('maya@x.io')))
    await cleanUp()
    expect((await app.signIn('maya@x.io', 'longenough')).status).toBe(429)
  })

  it("leaves an address's sign-up count for its hour", async () => {
    expect((await app.signUp({}, { body: { name: '' }, ip: IP })).status).toBe(400)
    await db().update(rateLimit).set({ count: 200, lastRequest: Date.now() - FIVE_MINUTES }).where(like(rateLimit.key, '%/sign-up/email'))
    await cleanUp()
    expect((await app.signUp({}, { ip: IP })).status).toBe(429)
    expect(await userCount()).toBe(0)
  })

  it('is told to keep rows for the longest window anything relies on', () => {
    const rules = app.auth.options.rateLimit?.customRules as Record<string, unknown>
    // An object: the library ignores a rule written as a function when it works out how long to keep rows.
    expect(rules['/__retention']).toBeTypeOf('object')
    const windows = [
      ...Object.values(RATE_LIMIT_RULES).map((rule) => rule.window),
      ...Object.entries(lockout).flatMap(([name, value]) => (name.endsWith('_WINDOW') ? [value as number] : [])),
    ]
    expect((rules['/__retention'] as { window: number }).window).toBeGreaterThanOrEqual(Math.max(...windows))
  })
})

// The handler reads these bodies (the per-email lockout), and Better Auth would also take a form post on two of them.
describe('a body that is not JSON', () => {
  const ROUTES = ['/sign-up/email', '/sign-in/email', '/sign-in/social']
  const FORM = 'application/x-www-form-urlencoded'
  const form = (fields: Record<string, string>) => new URLSearchParams(fields).toString()
  // JS's trim() takes the no-break space for blank, better-call's JSON pattern does not and finds the second type, and
  // the form parser reads the last type of a list.
  const DRESSED_AS_JSON = `\u00a0application/json;, ${FORM}`

  it('does not get past the lockout of an email', async () => {
    await app.signUp()
    for (let i = 0; i < 5; i++) expect((await app.signIn('maya@x.io', 'wrong-password')).status).toBe(401)
    const res = await app.authFetch('/api/auth/sign-in/email', {
      headers: { 'content-type': FORM },
      body: form({ email: 'maya@x.io', password: 'longenough' }),
    })
    expect(res.status).toBe(415)
    expect(res.headers.getSetCookie()).toEqual([])
  })

  it('does not take a form post dressed up as JSON past the lockout', async () => {
    await app.signUp()
    for (let i = 0; i < 5; i++) expect((await app.signIn('maya@x.io', 'wrong-password')).status).toBe(401)
    const res = await app.authFetch('/api/auth/sign-in/email', {
      headers: { 'content-type': DRESSED_AS_JSON },
      body: form({ email: 'maya@x.io', password: 'longenough' }),
    })
    expect(res.headers.getSetCookie()).toEqual([])
    expect(res.status).toBe(415)
  })

  it.each(
    ROUTES.flatMap((path) =>
      [FORM, `${FORM}; x=application/json`, 'multipart/form-data; boundary=x', 'text/plain', 'application/jsonx', 'application/csp+json', 'application/json, text/plain', '', DRESSED_AS_JSON, '\u00a0application/json'].map(
        (type) => [path, type] as const,
      ),
    ),
  )('refuses %s sent as "%s" in the app\'s error shape', async (path, type) => {
    const res = await app.authFetch(`/api/auth${path}`, {
      headers: { 'content-type': type },
      body: form({ name: 'Maya Rosen', email: 'maya@x.io', password: 'longenough', inviteCode: 'Cohort-7', provider: 'github' }),
    })
    expect(res.status).toBe(415)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await errorOf(res)).toEqual({ code: 'invalid_input', message: 'Request body must be JSON' })
    expect(await userCount()).toBe(0)
    expect(await db().select().from(rateLimit)).toEqual([])
  })

  it.each(['application/json; charset=utf-8', 'Application/JSON', ' application/json ;charset=UTF-8'])('takes "%s"', async (type) => {
    const headers = { 'content-type': type }
    expect((await app.signUp({}, { headers })).status).toBe(200)
    expect((await app.signIn('maya@x.io', 'longenough', { headers })).status).toBe(200)
  })
})

describe('URL shapes and the endpoint allow-list', () => {
  it('reaches the same Better Auth route directly and through the rewritten `__path` shape', async () => {
    await app.signUp()
    const direct = await app.signIn('maya@x.io', 'longenough')
    const rewritten = await app.authFetch('/api/auth?__path=sign-in/email', { body: { email: 'maya@x.io', password: 'longenough' } })
    expect(direct.status).toBe(200)
    expect(rewritten.status).toBe(200)
    const cookie = cookieOf(rewritten)
    expect((await body<{ user: { email: string } }>(rewritten)).user.email).toBe('maya@x.io')
    // get-session in both shapes, with another query parameter kept
    const viaDirect = await app.authFetch('/api/auth/get-session?disableCookieCache=true', { cookie })
    const viaRewrite = await app.authFetch('/api/auth?__path=get-session&disableCookieCache=true', { cookie })
    for (const res of [viaDirect, viaRewrite]) {
      expect(res.status).toBe(200)
      expect((await body<{ user: { email: string } }>(res)).user.email).toBe('maya@x.io')
    }
  })

  it('returns only the person and the session end from get-session, and no token from sign-up or sign-in', async () => {
    const signUp = await app.signUp()
    const signUpBody = await body<Record<string, unknown>>(signUp.clone())
    expect(Object.keys(signUpBody)).toEqual(['user'])
    const cookie = cookieOf(signUp)
    const res = await app.authFetch('/api/auth/get-session', { cookie })
    expect(res.status).toBe(200)
    const text = await res.text()
    const data = JSON.parse(text) as { user: Record<string, unknown>; session: Record<string, unknown> }
    expect(Object.keys(data).sort()).toEqual(['session', 'user'])
    expect(Object.keys(data.user).sort()).toEqual(['email', 'id', 'name', 'role'])
    expect(data.user).toMatchObject({ email: 'maya@x.io', name: 'Maya Rosen', role: 'user' })
    expect(Object.keys(data.session)).toEqual(['expiresAt'])
    expect(new Date(data.session.expiresAt as string).getTime()).toBeGreaterThan(Date.now())
    expect(text).not.toMatch(/token|ipAddress|userAgent|banned|banReason|banExpires|impersonatedBy/)
    const signIn = await app.signIn('maya@x.io', 'longenough')
    expect(Object.keys(await body<Record<string, unknown>>(signIn.clone()))).toEqual(['user'])
    expect(signIn.headers.getSetCookie().join(';')).toMatch(/session_token=/)
    expect(res.headers.get('content-length') ?? String(text.length)).toBe(String(text.length))
  })

  it('answers get-session with null and no error when signed out', async () => {
    const res = await app.authFetch('/api/auth/get-session')
    expect(res.status).toBe(200)
    expect(await res.json()).toBeNull()
  })

  it('refuses unlisted paths, dot segments and the wrong method', async () => {
    expect((await app.authFetch('/api/auth/ok')).status).toBe(404)
    expect((await app.authFetch('/api/auth')).status).toBe(404)
    expect((await app.authFetch('/api/auth?__path=sign-in/../admin/list-users')).status).toBe(404)
    expect((await app.authFetch('/api/auth?__path=%2E%2E/x')).status).toBe(404)
    const wrong = await app.authFetch('/api/auth/sign-in/email', { method: 'GET' })
    expect(wrong.status).toBe(405)
    expect(wrong.headers.get('allow')).toBe('POST')
  })

  it('signs out: the cookie stops working', async () => {
    const cookie = cookieOf(await app.signUp())
    expect((await app.authFetch('/api/auth/sign-out', { cookie, body: {} })).status).toBe(200)
    expect((await app.dataFetch('/api/data/me', { cookie })).status).toBe(401)
  })

  it('changes a password with revokeOtherSessions: the other session dies, the new password works', async () => {
    const first = cookieOf(await app.signUp())
    const second = cookieOf(await app.signIn('maya@x.io', 'longenough'))
    const res = await app.authFetch('/api/auth/change-password', {
      cookie: second,
      body: { currentPassword: 'longenough', newPassword: 'another-password', revokeOtherSessions: true },
    })
    expect(res.status).toBe(200)
    expect((await app.dataFetch('/api/data/me', { cookie: first })).status).toBe(401)
    expect((await app.signIn('maya@x.io', 'another-password')).status).toBe(200)
    const wrong = await app.authFetch('/api/auth/change-password', {
      cookie: cookieOf(await app.signIn('maya@x.io', 'another-password')),
      body: { currentPassword: 'longenough', newPassword: 'yet-another-pass' },
    })
    expect(wrong.status).toBe(400)
    expect((await errorOf(wrong)).reason).toBe('bad_credentials')
  })
})

describe('live connections (RC.9)', () => {
  const sessionIdOf = async (userId: string) => (await db().select().from(session).where(eq(session.userId, userId)))[0]!.id

  it('sign-out closes that session only; a sign-out with no session closes nothing', async () => {
    const rec = recordingPublisher()
    const live = createTestApp(db(), { hub: () => ({ ...rec, onlineFriends: async () => [], isMember: async () => true }) })
    const res = await live.signUp()
    const cookie = cookieOf(res)
    const id = (await body<{ user: { id: string } }>(res)).user.id
    const sessionId = await sessionIdOf(id)
    await live.authFetch('/api/auth/sign-out', { cookie: 'better-auth.session_token=forged', body: {} })
    expect(rec.calls).toEqual([])
    expect((await live.authFetch('/api/auth/sign-out', { cookie, body: {} })).status).toBe(200)
    expect(rec.calls).toEqual([{ op: 'closeSession', sessionId }])
  })

  it('a changed password closes every connection of the person with 4001; a wrong current password closes none', async () => {
    const rec = recordingPublisher()
    const live = createTestApp(db(), { hub: () => ({ ...rec, onlineFriends: async () => [], isMember: async () => true }) })
    const res = await live.signUp()
    const cookie = cookieOf(res)
    const id = (await body<{ user: { id: string } }>(res)).user.id
    const wrong = await live.authFetch('/api/auth/change-password', { cookie, body: { currentPassword: 'nope-nope-nope', newPassword: 'another-password' } })
    expect(wrong.status).toBe(400)
    expect(rec.calls).toEqual([])
    const ok = await live.authFetch('/api/auth/change-password', { cookie, body: { currentPassword: 'longenough', newPassword: 'another-password' } })
    expect(ok.status).toBe(200)
    expect(rec.calls).toEqual([{ op: 'closeUser', userId: id, code: WS_CLOSE.sessionEnded }])
  })
})

describe('session helpers', () => {
  it('getSessionUser, requireSession and requireAdmin', async () => {
    const maya = cookieOf(await app.signUp())
    const owner = cookieOf(await app.signUpVerified({ email: 'owner@x.io', name: 'Owner Person' }))
    const as = (cookie?: string) => new Request('http://localhost:5173/api/data/x', { headers: cookie ? { cookie } : {} })
    expect(await getSessionUser(as(), app.auth)).toBeNull()
    expect(await getSessionUser(as(maya), app.auth)).toMatchObject({ email: 'maya@x.io', role: 'member' })
    expect(await getSessionUser(as(owner), app.auth)).toMatchObject({ role: 'admin' })
    await expect(requireSession(as(), app.auth)).rejects.toMatchObject({ code: 'unauthenticated' })
    await expect(requireAdmin(as(maya), app.auth)).rejects.toMatchObject({ code: 'forbidden' })
    await expect(requireAdmin(as(owner), app.auth)).resolves.toMatchObject({ role: 'admin' })
  })

  it('requireMember is requireSession plus a repaired profile', async () => {
    const cookie = cookieOf(await app.signUp())
    const as = (c?: string) => new Request('http://localhost:5173/api/data/x', { headers: c ? { cookie: c } : {} })
    await db().delete(profiles)
    await db().delete(alertPrefs)
    expect(await db().select().from(profiles)).toHaveLength(0)
    await expect(requireMember(as(), db(), app.auth)).rejects.toMatchObject({ code: 'unauthenticated' })
    const me = await requireMember(as(cookie), db(), app.auth)
    expect(me).toMatchObject({ email: 'maya@x.io', role: 'member' })
    const [profile] = await db().select().from(profiles).where(eq(profiles.userId, me.userId))
    expect(profile).toMatchObject({ handle: 'maya-rosen', onboardedAt: null })
    expect(await db().select().from(alertPrefs)).toHaveLength(1)
    await requireMember(as(cookie), db(), app.auth) // already there: nothing changes
    expect(await db().select().from(profiles)).toHaveLength(1)
  })

  it('withSession answers 401 unauthenticated without a cookie and passes the SessionUser with one', async () => {
    const route = withSession(async (_request, me) => Response.json({ userId: me.userId, email: me.email, role: me.role }), app.auth)
    const none = await route(new Request('http://localhost:5173/x'))
    expect(none.status).toBe(401)
    expect((await errorOf(none)).code).toBe('unauthenticated')
    const signUp = await app.signUp()
    const ok = await route(new Request('http://localhost:5173/x', { headers: { cookie: cookieOf(signUp) } }))
    expect(ok.status).toBe(200)
    expect(await ok.json()).toMatchObject({ email: 'maya@x.io', role: 'member' })
  })
})

afterEach(() => vi.restoreAllMocks())
