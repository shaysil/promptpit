import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SessionInfo } from '../../shared/data-api.ts'
import { account, alertPrefs, friendRequests, friendships, profiles, user } from '../_db/schema.ts'
import { seed } from '../_db/seed/index.ts'
import { createTestDb, resetTestDb } from '../test/db.ts'
import { cookieOf, createTestApp, type TestApp } from '../test/request.ts'
import { getSessionUser, requireAdmin, requireSession, withSession } from './session.ts'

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
  it('Owner@X.io signs up as admin; without that email in ADMIN_EMAILS the next sign-in is a member', async () => {
    const res = await app.signUp({ email: 'Owner@X.io', name: 'Owner Person' })
    expect(res.status).toBe(200)
    const first = (await body<{ data: SessionInfo }>(await app.dataFetch('/api/data/me', { cookie: cookieOf(res) }))).data
    expect(first.user.role).toBe('admin')
    const [stored] = await db().select().from(user).where(eq(user.email, 'owner@x.io'))
    expect(stored!.role).toBe('admin') // a single role, never a list

    const demoted = createTestApp(db(), { env: { adminEmails: [] } })
    const signedIn = await demoted.signIn('owner@x.io', 'longenough')
    expect(signedIn.status).toBe(200)
    const second = (await body<{ data: SessionInfo }>(await demoted.dataFetch('/api/data/me', { cookie: cookieOf(signedIn) }))).data
    expect(second.user.role).toBe('member')
    const [after] = await db().select().from(user).where(eq(user.email, 'owner@x.io'))
    expect(after!.role).toBe('user')

    // and back: the list promotes at the next sign-in
    const promoted = await app.signIn('owner@x.io', 'longenough')
    const third = (await body<{ data: SessionInfo }>(await app.dataFetch('/api/data/me', { cookie: cookieOf(promoted) }))).data
    expect(third.user.role).toBe('admin')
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

  it('limits sign-in to 5 per minute per IP: the 6th is 429 with Retry-After; another IP is unaffected', async () => {
    await app.signUp()
    for (let i = 0; i < 5; i++) expect((await app.signIn('maya@x.io', 'wrong-password', { ip: '203.0.113.9' })).status).toBe(401)
    const sixth = await app.signIn('maya@x.io', 'longenough', { ip: '203.0.113.9' })
    expect(sixth.status).toBe(429)
    expect((await errorOf(sixth)).code).toBe('rate_limited')
    expect(Number(sixth.headers.get('retry-after'))).toBeGreaterThan(0)
    expect((await app.signIn('maya@x.io', 'longenough', { ip: '203.0.113.10' })).status).toBe(200)
  })

  it('limits sign-up to 5 per hour per IP, keyed by x-real-ip and not by a forged x-forwarded-for', async () => {
    for (let i = 0; i < 5; i++) {
      expect((await app.signUp({ email: `p${i}@x.io`, name: `Person ${i}` }, { ip: '203.0.113.7', headers: { 'x-forwarded-for': `9.9.9.${i}` } })).status).toBe(200)
    }
    const sixth = await app.signUp({ email: 'p6@x.io' }, { ip: '203.0.113.7', headers: { 'x-forwarded-for': '9.9.9.99' } })
    expect(sixth.status).toBe(429)
    expect(await userCount()).toBe(5)
  })

  it('writes nothing containing a password to console.* on failed sign-ins and sign-ups', async () => {
    await app.signUp()
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) => vi.spyOn(console, level).mockImplementation(() => {}))
    try {
      await app.signIn('maya@x.io', 'hunter2-secret-pw')
      await app.signIn('nobody@x.io', 'hunter2-secret-pw')
      await app.signUp({ email: 'maya@x.io', password: 'hunter2-secret-pw' })
      await app.signUp({ email: 'new@x.io', password: 'hunter2-secret-pw', inviteCode: 'wrong' })
      const printed = spies.flatMap((spy) => spy.mock.calls).map((args) => args.map((a) => (a instanceof Error ? `${a.message} ${a.stack}` : JSON.stringify(a))).join(' ')).join('\n')
      expect(printed).not.toContain('hunter2-secret-pw')
    } finally {
      for (const spy of spies) spy.mockRestore()
    }
  })
})

describe('URL shapes and the endpoint allow-list', () => {
  it('reaches the same Better Auth route directly and through the vercel.json rewrite shape', async () => {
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

describe('session helpers', () => {
  it('getSessionUser, requireSession and requireAdmin', async () => {
    const maya = cookieOf(await app.signUp())
    const owner = cookieOf(await app.signUp({ email: 'owner@x.io', name: 'Owner Person' }))
    const as = (cookie?: string) => new Request('http://localhost:5173/api/data/x', { headers: cookie ? { cookie } : {} })
    expect(await getSessionUser(as(), app.auth)).toBeNull()
    expect(await getSessionUser(as(maya), app.auth)).toMatchObject({ email: 'maya@x.io', role: 'member' })
    expect(await getSessionUser(as(owner), app.auth)).toMatchObject({ role: 'admin' })
    await expect(requireSession(as(), app.auth)).rejects.toMatchObject({ code: 'unauthenticated' })
    await expect(requireAdmin(as(maya), app.auth)).rejects.toMatchObject({ code: 'forbidden' })
    await expect(requireAdmin(as(owner), app.auth)).resolves.toMatchObject({ role: 'admin' })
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
