// GitHub and Google sign-in behind the cohort invite code (PLAN MS.1, SPEC §6.2). Real Better Auth on a test database;
// the providers are faked (api/_test/oauth.ts).
import { eq } from 'drizzle-orm'
import { createHash } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { SOCIAL_PROVIDERS, type SocialProvider } from '../../shared/domain/social.ts'
import { account, alertPrefs, friendRequests, friendships, profiles, rateLimit, session, user, verification } from '../_db/schema.ts'
import { seed } from '../_db/seed/index.ts'
import { createTestDb, resetTestDb } from '../_test/db.ts'
import { fakeProvider, fakeTokens, googleIdToken, socialFlow, TEST_OAUTH } from '../_test/oauth.ts'
import { cookieOf, createTestApp, TEST_ORIGIN, type TestApp } from '../_test/request.ts'
import { trustedIp } from './auth.ts'
import { recordInviteFailure } from './lockout.ts'
import { providerDisplayName } from './social.ts'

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
const NOW = new Date('2026-12-07T12:00:00.000Z')
const JOIN = { requestSignUp: true, inviteCode: 'Cohort-7' } as const
const MAYA = { id: '1001', email: 'maya@x.io', name: 'Maya Rosen' }

const userCount = async () => (await db().select().from(user)).length
const accounts = () => db().select().from(account)
const errorOf = async (response: Response) => ((await response.json()) as { error: { code: string; reason?: string } }).error
const location = (response: Response) => new URL(response.headers.get('location') ?? 'missing:', TEST_ORIGIN)
const sessionCookie = (response: Response) => response.headers.getSetCookie().find((line) => /session_token=[^;]+/.test(line))

/** The callback was refused: back to the screen it started from with `error`, no session. */
function expectRefused(callback: Response | undefined, error: string, path = '/welcome/create') {
  expect(callback?.status).toBe(302)
  const url = location(callback!)
  expect(url.origin).toBe(TEST_ORIGIN)
  expect(url.pathname).toBe(path)
  expect(url.searchParams.get('error')).toBe(error)
  expect(url.searchParams.get('next')).toBe('/after')
  expect(sessionCookie(callback!)).toBeUndefined()
}

function expectSignedIn(callback: Response | undefined) {
  expect(callback?.status).toBe(302)
  expect(callback!.headers.get('location')).toBe('/after')
  expect(sessionCookie(callback!)).toMatch(/HttpOnly/i)
}

async function expectNoTokens() {
  for (const row of await accounts()) {
    expect({ accessToken: row.accessToken, refreshToken: row.refreshToken, idToken: row.idToken }).toEqual({
      accessToken: null,
      refreshToken: null,
      idToken: null,
    })
  }
}

describe.each(SOCIAL_PROVIDERS)('%s', (provider: SocialProvider) => {
  it('sends the person to the provider with our callback address', async () => {
    const { start } = await socialFlowStartOnly(provider)
    const body = (await start.json()) as { url: string; redirect: boolean }
    const url = new URL(body.url)
    expect(url.host).toBe(provider === 'github' ? 'github.com' : 'accounts.google.com')
    expect(url.searchParams.get('client_id')).toBe(TEST_OAUTH[provider].clientId)
    expect(url.searchParams.get('redirect_uri')).toBe(`${TEST_ORIGIN}/api/auth/callback/${provider}`)
    expect(body.url).not.toContain(TEST_OAUTH[provider].clientSecret)
    expect(body.url.toLowerCase()).not.toContain('cohort')
    expect(start.headers.get('cache-control')).toBe('no-store')
  })

  it('creates the account, profile, alert prefs and welcome package with a valid code, and stores no token', async () => {
    await seed(db(), NOW)
    const before = await userCount()
    fakeProvider(provider, MAYA)

    const { callback } = await socialFlow(app, provider, { ...JOIN, inviteCode: ' cohort-7 ' })
    expectSignedIn(callback)
    expect(callback!.headers.get('cache-control')).toBe('no-store')
    expect(callback!.headers.getSetCookie().join('\n')).not.toContain('account_data')

    expect(await userCount()).toBe(before + 1)
    const [me] = await db().select().from(user).where(eq(user.email, 'maya@x.io'))
    expect(me).toMatchObject({ name: 'Maya Rosen', emailVerified: true, role: 'user', image: null })
    const [profile] = await db().select().from(profiles).where(eq(profiles.userId, me!.id))
    expect(profile).toMatchObject({ onboardedAt: null, isSeed: false, locale: 'en' })
    expect(profile!.handle).toMatch(/^maya-rosen/)
    const [prefs] = await db().select().from(alertPrefs).where(eq(alertPrefs.userId, me!.id))
    expect(prefs).toMatchObject({ like: true, comment: true, friendRequest: true, friendAccept: true, friendPost: true })
    const mine = (await db().select().from(friendships)).filter((f) => f.userA === me!.id || f.userB === me!.id)
    expect(mine).toHaveLength(4)
    expect(await db().select().from(friendRequests).where(eq(friendRequests.toId, me!.id))).toHaveLength(1)

    const own = await db().select().from(account).where(eq(account.userId, me!.id))
    expect(own).toHaveLength(1)
    expect(own[0]).toMatchObject({ providerId: provider, accountId: '1001', password: null, accessToken: null, refreshToken: null, idToken: null })

    const info = await app.authFetch('/api/auth/get-session', { cookie: cookieOf(callback!) })
    expect(((await info.json()) as { user: { email: string } }).user.email).toBe('maya@x.io')
  })

  it('gives an ADMIN_EMAILS address the admin role', async () => {
    fakeProvider(provider, { id: '1', email: 'owner@x.io', name: 'Owner Person' })
    expectSignedIn((await socialFlow(app, provider, JOIN)).callback)
    expect((await db().select().from(user))[0]!.role).toBe('admin')
  })

  it('lets a returning person sign in with no code, still storing no token', async () => {
    fakeProvider(provider, MAYA)
    await socialFlow(app, provider, JOIN)
    const { callback } = await socialFlow(app, provider)
    expectSignedIn(callback)
    expect(await userCount()).toBe(1)
    expect(await accounts()).toHaveLength(1)
    await expectNoTokens()
  })

  it('lets a returning person sign in after the code is rotated or removed', async () => {
    fakeProvider(provider, MAYA)
    await socialFlow(app, provider, JOIN)
    const closed = createTestApp(db(), { env: { oauth: TEST_OAUTH, inviteCode: undefined } })
    expectSignedIn((await socialFlow(closed, provider)).callback)
  })

  it('Sign in with an unknown provider account creates nothing', async () => {
    fakeProvider(provider, MAYA)
    const { callback } = await socialFlow(app, provider)
    expectRefused(callback, 'signup_disabled', '/welcome')
    expect(await userCount()).toBe(0)
    expect(await accounts()).toHaveLength(0)
  })

  it.each([
    ['wrong', { inviteCode: 'wrong' }],
    ['empty', { inviteCode: '' }],
    ['missing', {}],
    ['not a string', { body: { additionalData: { inviteCode: ['Cohort-7'] } } }],
    ['outside additionalData', { body: { inviteCode: 'Cohort-7' } }],
  ])('refuses a sign-up start with a %s code: 403 bad_invite, no user', async (_label, opts) => {
    fakeProvider(provider, MAYA)
    const { start, callback } = await socialFlow(app, provider, { requestSignUp: true, ...opts })
    expect(start.status).toBe(403)
    expect(await errorOf(start)).toMatchObject({ code: 'forbidden', reason: 'bad_invite' })
    expect(callback).toBeUndefined()
    expect(await userCount()).toBe(0)
    expect(await db().select().from(verification)).toHaveLength(0)
  })

  it.each([
    ['omits requestSignUp and forges the server context', { body: { additionalData: { serverContext: { inviteCode: 'Cohort-7' }, requestSignUp: true } } }, 'signup_disabled'],
    ['omits requestSignUp with the right code', { inviteCode: 'Cohort-7' }, 'signup_disabled'],
  ])('creates nothing when the client %s', async (_label, opts, error) => {
    fakeProvider(provider, MAYA)
    const { callback } = await socialFlow(app, provider, opts)
    expectRefused(callback, error, '/welcome')
    expect(await userCount()).toBe(0)
  })

  it('takes no server context from the client: a forged one does not replace the code check', async () => {
    fakeProvider(provider, MAYA)
    const { start } = await socialFlow(app, provider, {
      requestSignUp: true,
      body: { additionalData: { serverContext: { inviteCode: 'Cohort-7' } } },
    })
    expect(start.status).toBe(403)
    expect(await userCount()).toBe(0)
  })

  it('creates nothing when the code is rotated while the person is at the provider', async () => {
    fakeProvider(provider, MAYA)
    const rotated = createTestApp(db(), { env: { oauth: TEST_OAUTH, inviteCode: 'cohort-8' } })
    const { callback } = await socialFlow(app, provider, { ...JOIN, callbackApp: rotated })
    expectRefused(callback, 'BAD_INVITE')
    expect(await userCount()).toBe(0)
    expect(await accounts()).toHaveLength(0)
  })

  it('is closed when the server has no invite code', async () => {
    fakeProvider(provider, MAYA)
    const closed = createTestApp(db(), { env: { oauth: TEST_OAUTH, inviteCode: undefined } })
    const { start } = await socialFlow(closed, provider, JOIN)
    expect(start.status).toBe(403)
    expect(await userCount()).toBe(0)
  })

  it('keeps proof of the code in the server context, not the code', async () => {
    await socialFlowStartOnly(provider)
    const [row] = await db().select().from(verification)
    const { serverContext } = JSON.parse(row!.value) as { serverContext: Record<string, string> }
    expect(Object.keys(serverContext)).toEqual(['inviteProof'])
    expect(serverContext.inviteProof).toMatch(/^[0-9a-f]{64}$/)
    expect(serverContext.inviteProof).not.toBe(createHash('sha256').update('cohort-7').digest('hex'))
    expect(JSON.stringify(serverContext).toLowerCase()).not.toContain('cohort')
  })

  it('creates nothing from an unverified provider email', async () => {
    fakeProvider(provider, { ...MAYA, verified: false })
    const { callback } = await socialFlow(app, provider, JOIN)
    expectRefused(callback, 'email_not_verified')
    expect(await userCount()).toBe(0)
    expect(await accounts()).toHaveLength(0)
  })

  it('creates nothing when the provider gives no email', async () => {
    fakeProvider(provider, { id: '1001', name: 'Maya Rosen' })
    const { callback } = await socialFlow(app, provider, JOIN)
    expectRefused(callback, 'email_not_found')
    expect(await userCount()).toBe(0)
  })

  it('does not take over a password account with the same email, from Sign in or Create account', async () => {
    await app.signUp()
    fakeProvider(provider, MAYA)
    expectRefused((await socialFlow(app, provider)).callback, 'account_not_linked', '/welcome')
    expectRefused((await socialFlow(app, provider, JOIN)).callback, 'account_not_linked')
    expect(await userCount()).toBe(1)
    expect((await accounts()).map((a) => a.providerId)).toEqual(['credential'])
  })

  it('returns a cancelled sign-in to the screen it started from', async () => {
    const { start } = await socialFlowStartOnly(provider)
    const { url } = (await start.clone().json()) as { url: string }
    const state = new URL(url).searchParams.get('state')!
    const callback = await app.authFetch(`/api/auth/callback/${provider}?error=access_denied&state=${state}`, { cookie: cookieOf(start) })
    expectRefused(callback, 'access_denied')
    expect(await userCount()).toBe(0)
  })

  it('refuses a used callback URL, with or without the old state cookie, and never makes a second account', async () => {
    fakeProvider(provider, MAYA)
    const { start, callback, callbackUrl } = await socialFlow(app, provider, JOIN)
    expectSignedIn(callback)
    for (const cookie of [cookieOf(start), undefined]) {
      const again = await app.authFetch(callbackUrl!, cookie ? { cookie } : {})
      expect(again.status).toBe(302)
      expect(location(again).pathname).toBe('/welcome')
      expect(location(again).searchParams.get('error')).toBeTruthy()
      expect(sessionCookie(again)).toBeUndefined()
    }
    expect(await userCount()).toBe(1)
  })

  it('makes one account when the same callback loads twice at once', async () => {
    fakeProvider(provider, MAYA)
    const { start } = await socialFlowStartOnly(provider)
    const { url } = (await start.clone().json()) as { url: string }
    const callbackUrl = `/api/auth/callback/${provider}?code=fake-code&state=${new URL(url).searchParams.get('state')}`
    const visit = () => app.authFetch(callbackUrl, { cookie: cookieOf(start) })
    const results = await Promise.all([visit(), visit()])
    expect(results.map((r) => r.status)).toEqual([302, 302])
    expect(await userCount()).toBe(1)
    expect(await accounts()).toHaveLength(1)
  })

  it('refuses a callback from a browser that did not start the flow', async () => {
    fakeProvider(provider, MAYA)
    const { start } = await socialFlowStartOnly(provider)
    const { url } = (await start.json()) as { url: string }
    const state = new URL(url).searchParams.get('state')!
    const callback = await app.authFetch(`/api/auth/callback/${provider}?code=fake-code&state=${state}`)
    expect(callback.status).toBe(302)
    expect(location(callback).searchParams.get('error')).toBe('state_mismatch')
    expect(sessionCookie(callback)).toBeUndefined()
    expect(await userCount()).toBe(0)
  })

  it.each([
    ['no state', 'code=fake-code'],
    ['nothing at all', ''],
    ['a made-up state', 'code=fake-code&state=nope'],
    ['a repeated parameter', 'code=fake-code&state=a&state=b'],
  ])('redirects a callback with %s to /welcome, never an error page', async (_label, query) => {
    fakeProvider(provider, MAYA)
    const callback = await app.authFetch(`/api/auth/callback/${provider}?${query}`)
    expect(callback.status).toBe(302)
    const url = location(callback)
    expect(url.origin).toBe(TEST_ORIGIN)
    expect(url.pathname).toBe('/welcome')
    expect(url.searchParams.get('error')).toBeTruthy()
    expect(callback.headers.get('cache-control')).toBe('no-store')
    expect(await userCount()).toBe(0)
  })

  it('works behind the rewritten `__path` shape', async () => {
    fakeProvider(provider, MAYA)
    const { start } = await socialFlowStartOnly(provider)
    const { url } = (await start.json()) as { url: string }
    const state = new URL(url).searchParams.get('state')!
    const callback = await app.authFetch(`/api/auth?__path=callback/${provider}&code=fake-code&state=${state}`, { cookie: cookieOf(start) })
    expectSignedIn(callback)
  })

  it.each([
    ['callbackURL', 'https://evil.test'],
    ['callbackURL', '//evil.test'],
    ['errorCallbackURL', 'https://evil.test/welcome'],
    ['newUserCallbackURL', 'https://evil.test'],
  ])('refuses a start whose %s is %s', async (field, value) => {
    fakeProvider(provider, MAYA)
    const { start, callback } = await socialFlow(app, provider, { ...JOIN, body: { [field]: value } })
    expect(start.status).toBe(403)
    expect(start.headers.get('location')).toBeNull()
    expect(callback).toBeUndefined()
    expect(await db().select().from(verification)).toHaveLength(0)
  })

  it('never prints a token or the client secret', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) => vi.spyOn(console, level).mockImplementation(() => {}))
    try {
      fakeProvider(provider, { ...MAYA, verified: false })
      await socialFlow(app, provider, JOIN)
      fakeProvider(provider, MAYA)
      await socialFlow(app, provider, JOIN)
      await socialFlow(app, provider)
      const printed = spies
        .flatMap((spy) => spy.mock.calls)
        .map((args) => args.map((a) => (a instanceof Error ? `${a.name} ${a.message} ${a.stack}` : typeof a === 'string' ? a : JSON.stringify(a))).join(' '))
        .join('\n')
      const { accessToken, refreshToken } = fakeTokens(provider, '1001')
      for (const secret of [accessToken, refreshToken, TEST_OAUTH[provider].clientSecret]) expect(printed).not.toContain(secret)
    } finally {
      for (const spy of spies) spy.mockRestore()
    }
  })
})

/** The first half of a Create account flow only. */
async function socialFlowStartOnly(provider: SocialProvider): Promise<{ start: Response }> {
  const start = await app.authFetch('/api/auth/sign-in/social', {
    body: {
      provider,
      callbackURL: '/after',
      errorCallbackURL: '/welcome/create?next=%2Fafter',
      requestSignUp: true,
      additionalData: { inviteCode: 'Cohort-7' },
    },
  })
  expect(start.status).toBe(200)
  return { start }
}

describe('two providers, one email', () => {
  it('signs the second provider into the same account when both emails are verified', async () => {
    fakeProvider('github', MAYA)
    fakeProvider('google', { ...MAYA, id: '2002' })
    await socialFlow(app, 'github', JOIN)
    expectSignedIn((await socialFlow(app, 'google')).callback)
    expect(await userCount()).toBe(1)
    const rows = await accounts()
    expect(rows.map((r) => r.providerId).sort()).toEqual(['github', 'google'])
    expect(new Set(rows.map((r) => r.userId)).size).toBe(1)
    await expectNoTokens()
  })

  it('does not link a second provider whose email is unverified', async () => {
    fakeProvider('github', MAYA)
    fakeProvider('google', { ...MAYA, id: '2002', verified: false })
    await socialFlow(app, 'github', JOIN)
    expectRefused((await socialFlow(app, 'google')).callback, 'account_not_linked', '/welcome')
    expect(await accounts()).toHaveLength(1)
  })
})

describe('names from a provider', () => {
  it.each([
    ['  Maya Rosen  ', 'maya@x.io', 'Maya Rosen'],
    ['😀'.repeat(80), 'maya@x.io', '😀'.repeat(60)],
    [`${'a'.repeat(59)} b`, 'maya@x.io', 'a'.repeat(59)],
    ['', 'maya.r@x.io', 'maya.r'],
    ['  \n\t ', 'maya.r@x.io', 'maya.r'],
    ['', `${'p'.repeat(64)}@x.io`, 'p'.repeat(60)],
  ])('providerDisplayName(%j, %s)', (name, email, expected) => {
    expect(providerDisplayName(name, email)).toBe(expected)
  })

  it.each(SOCIAL_PROVIDERS)('stores an 80-code-point %s name cut to 60, with a handle', async (provider) => {
    fakeProvider(provider, { ...MAYA, name: '😀'.repeat(80) })
    expectSignedIn((await socialFlow(app, provider, JOIN)).callback)
    expect((await db().select().from(user))[0]!.name).toBe('😀'.repeat(60))
    expect((await db().select().from(profiles))[0]!.handle).toBeTruthy()
  })

  it('uses the email local part when Google gives no name', async () => {
    fakeProvider('google', { ...MAYA, email: 'maya.r@x.io', name: '' })
    expectSignedIn((await socialFlow(app, 'google', JOIN)).callback)
    expect((await db().select().from(user))[0]!.name).toBe('maya.r')
    expect((await db().select().from(profiles))[0]!.handle).toBeTruthy()
  })

  it('uses the GitHub login when GitHub gives no name', async () => {
    fakeProvider('github', { ...MAYA, name: '' })
    expectSignedIn((await socialFlow(app, 'github', JOIN)).callback)
    expect((await db().select().from(user))[0]!.name).toBe('octo-1001')
  })
})

describe('other ways in are closed', () => {
  it('refuses a Google ID token, even a valid one, to sign up or to sign in', async () => {
    fakeProvider('google', MAYA)
    const body = { provider: 'google', idToken: { token: googleIdToken(MAYA) } }
    const signUp = await app.authFetch('/api/auth/sign-in/social', {
      body: { ...body, requestSignUp: true, additionalData: { inviteCode: 'Cohort-7' } },
    })
    expect(signUp.status).toBe(403)
    expect(await userCount()).toBe(0)

    await socialFlow(app, 'google', JOIN)
    const sessions = (await db().select().from(session)).length
    const signIn = await app.authFetch('/api/auth/sign-in/social', { body })
    expect(signIn.status).toBe(403)
    expect(signIn.headers.getSetCookie()).toEqual([])
    expect((await db().select().from(session)).length).toBe(sessions)
  })

  it('refuses a Google ID token on the link route too, even a valid one for the signed-in person', async () => {
    const cookie = cookieOf(await app.signUp())
    fakeProvider('google', MAYA)
    const res = await app.authFetch('/api/auth/link-social', {
      cookie,
      body: { provider: 'google', idToken: { token: googleIdToken(MAYA) } },
    })
    expect(res.status).toBe(403)
    expect((await accounts()).map((a) => a.providerId)).toEqual(['credential'])
  })

  it('creates no user from any other server path (fail closed)', async () => {
    await expect(app.auth.api.createUser({ body: { email: 'side@x.io', password: 'longenough', name: 'Side Door' } })).rejects.toThrow()
    expect(await userCount()).toBe(0)
  })

  it('keeps the other account endpoints off the HTTP allow-list', async () => {
    const cookie = cookieOf(await app.signUp())
    for (const path of ['unlink-account', 'get-access-token', 'refresh-token']) {
      expect((await app.authFetch(`/api/auth/${path}`, { cookie, body: { providerId: 'github' } })).status).toBe(404)
    }
    expect((await app.authFetch('/api/auth/account-info', { cookie })).status).toBe(404)
    expect((await app.authFetch('/api/auth/callback/facebook')).status).toBe(404)
  })

  it('lands on /welcome even when BETTER_AUTH_URL ends with a slash', async () => {
    const slashed = createTestApp(db(), { env: { oauth: TEST_OAUTH, authUrl: `${TEST_ORIGIN}/` } })
    const callback = await slashed.authFetch('/api/auth/callback/github')
    expect(location(callback).pathname).toBe('/welcome')
  })

  it('refuses a cross-origin start', async () => {
    const res = await app.authFetch('/api/auth/sign-in/social', { origin: 'https://evil.test', body: { provider: 'github' } })
    expect(res.status).toBe(403)
    expect((await errorOf(res)).reason).toBe('bad_origin')
  })
})

// Better Auth spreads a client's `additionalData` into the state it stores, and the invite code arrives in it.
describe('what a start leaves behind', () => {
  const CODE = 'Zebra-Quartz-9'
  const MARKER = 'client-marker'

  it.each([
    ['a Create account start', '/sign-in/social', true],
    ['a Sign in start', '/sign-in/social', false],
    ['a connect', '/link-social', false],
    ['a connect that asks to sign up', '/link-social', true],
  ])('keeps neither the invite code nor anything else of additionalData: %s', async (_label, path, requestSignUp) => {
    app = createTestApp(db(), { env: { oauth: TEST_OAUTH, inviteCode: CODE } })
    const cookie = path === '/link-social' ? cookieOf(await app.signUp({ inviteCode: CODE })) : undefined
    const res = await app.authFetch(`/api/auth${path}`, {
      ...(cookie ? { cookie } : {}),
      body: {
        provider: 'github',
        callbackURL: '/after',
        ...(requestSignUp ? { requestSignUp: true } : {}),
        additionalData: { inviteCode: CODE, [MARKER]: MARKER },
      },
    })
    expect(res.status).toBe(200)

    const rows = await db().select().from(verification)
    expect(rows).toHaveLength(1)
    const stored = JSON.stringify(rows).toLowerCase()
    expect(stored).not.toContain(CODE.toLowerCase())
    expect(stored).not.toContain(MARKER)
    const sent = [...res.headers, ...res.headers.getSetCookie().map((line) => ['set-cookie', line])]
      .map(([name, value]) => `${name}: ${value} ${decodeURIComponent(value!)}`)
      .join('\n')
    expect(sent.toLowerCase()).not.toContain(CODE.toLowerCase())
    expect((await res.text()).toLowerCase()).not.toContain(CODE.toLowerCase())
  })
})

describe('guessing the invite code', () => {
  const IP = '203.0.113.7'
  const guess = (ip: string | undefined, inviteCode = 'wrong') =>
    socialFlow(app, 'github', { requestSignUp: true, inviteCode, ...(ip ? { ip } : {}) }).then((flow) => flow.start)
  const seedFailures = async (ip: string | null, times: number) => {
    for (let i = 0; i < times; i++) await recordInviteFailure(db(), ip)
  }

  it('refuses sign-up starts after 30 bad codes in an hour from one IP, but not Sign in', async () => {
    expect((await guess(IP)).status).toBe(403) // counts as one
    await seedFailures(IP, 29)
    const locked = await guess(IP, 'Cohort-7')
    expect(locked.status).toBe(429)
    expect((await errorOf(locked)).code).toBe('rate_limited')
    expect(Number(locked.headers.get('retry-after'))).toBeGreaterThan(0)
    expect(Number(locked.headers.get('retry-after'))).toBeLessThanOrEqual(3600)
    expect((await socialFlow(app, 'github', { ip: IP, body: { callbackURL: '/after' } })).start.status).toBe(200)
    expect((await guess('203.0.113.8')).status).toBe(403)
    // the address itself is not stored in the counter's key
    const keys = (await db().select().from(rateLimit)).map((r) => r.key).filter((k) => k.startsWith('invite-fail:'))
    expect(keys.length).toBe(2)
    expect(keys.join(' ')).not.toContain('203.0.113')
  })

  it('counts an IPv6 /64 as one caller, like the library limiter', async () => {
    await seedFailures(trustedIp(new Headers({ 'x-real-ip': '2001:db8:1:2::1' })), 30)
    expect((await guess('2001:db8:1:2:ffff::9')).status).toBe(429)
    expect((await guess('2001:db8:1:3::1')).status).toBe(403)
  })

  it('does not count good codes, and a new window starts after an hour', async () => {
    for (let i = 0; i < 3; i++) expect((await guess(IP, 'Cohort-7')).status).toBe(200)
    expect((await db().select().from(rateLimit)).filter((r) => r.key.startsWith('invite-fail:'))).toEqual([])
    await seedFailures(IP, 30)
    expect((await guess(IP, 'Cohort-7')).status).toBe(429)
    await db().update(rateLimit).set({ lastRequest: Date.now() - 61 * 60 * 1000 })
    expect((await guess(IP, 'Cohort-7')).status).toBe(200)
  })

  it('shares one budget with email sign-up: a wrong email code counts against social sign-up', async () => {
    await seedFailures(IP, 29)
    expect((await app.signUp({ inviteCode: 'wrong' }, { ip: IP })).status).toBe(403)
    expect((await guess(IP, 'Cohort-7')).status).toBe(429)
  })

  it('and a wrong social code counts against email sign-up', async () => {
    await seedFailures(IP, 29)
    expect((await guess(IP)).status).toBe(403)
    const locked = await app.signUp({ inviteCode: 'Cohort-7' }, { ip: IP })
    expect(locked.status).toBe(429)
    expect((await errorOf(locked)).code).toBe('rate_limited')
    expect(Number(locked.headers.get('retry-after'))).toBeGreaterThan(0)
    expect(await userCount()).toBe(0)
    expect((await app.signUp({ inviteCode: 'Cohort-7' }, { ip: '203.0.113.8' })).status).toBe(200)
  })

  it('does not count a good code on the email route', async () => {
    await seedFailures(IP, 29)
    expect((await app.signUp({ inviteCode: 'Cohort-7' }, { ip: IP })).status).toBe(200)
    expect((await app.signUp({ email: 'b@x.io', inviteCode: 'Cohort-7' }, { ip: IP })).status).toBe(200)
    expect((await guess(IP, 'Cohort-7')).status).toBe(200)
  })

  it('shares one bucket of 10 times the size when there is no trusted IP', async () => {
    await seedFailures(null, 299)
    expect((await guess(undefined)).status).toBe(403)
    expect((await guess(undefined, 'Cohort-7')).status).toBe(429)
  }, 45_000)

  it('limits social starts to 60 a minute per IP', async () => {
    const start = () => app.authFetch('/api/auth/sign-in/social', { body: { provider: 'github', callbackURL: '/' }, ip: IP })
    for (let i = 0; i < 60; i++) expect((await start()).status).toBe(200)
    const next = await start()
    expect(next.status).toBe(429)
    expect(Number(next.headers.get('retry-after'))).toBeGreaterThan(0)
  })
})

describe('GET /api/auth/providers', () => {
  const providersOf = async (target: TestApp) => {
    const res = await target.authFetch('/api/auth/providers')
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    return res.json()
  }

  it('lists only the configured providers, with no session', async () => {
    expect(await providersOf(app)).toEqual({ providers: ['github', 'google'] })
    expect(await providersOf(createTestApp(db(), { env: { oauth: { google: TEST_OAUTH.google } } }))).toEqual({ providers: ['google'] })
    expect(await providersOf(createTestApp(db(), { env: { oauth: {} } }))).toEqual({ providers: [] })
  })

  it('answers 404 to a start with an unconfigured provider, and 405 to a POST', async () => {
    const none = createTestApp(db(), { env: { oauth: {} } })
    for (const provider of SOCIAL_PROVIDERS) expect((await socialFlow(none, provider)).start.status).toBe(404)
    expect((await app.authFetch('/api/auth/providers', { body: {} })).status).toBe(405)
  })
})

// Connecting a provider to the account one is signed into (PLAN MS.2, design rule 5).

const WORK = { id: '3003', email: 'maya.work@y.io', name: 'Someone Else' }

/** An email + password account, signed in. */
async function member(name = 'Maya Rosen', email = 'maya@x.io') {
  // The ADMIN_EMAILS address has to be verified to be an admin (SEC.1).
  const res = email === 'owner@x.io' ? await app.signUpVerified({ name, email }) : await app.signUp({ name, email })
  const { user: created } = (await res.json()) as { user: { id: string } }
  return { id: created.id, cookie: cookieOf(res) }
}
const connect = (provider: SocialProvider, cookie: string, opts: Parameters<typeof socialFlow>[2] = {}) =>
  socialFlow(app, provider, { path: '/link-social', cookie, ...opts })
const providersOfUser = async (userId: string) => (await db().select().from(account).where(eq(account.userId, userId))).map((a) => a.providerId).sort()
const sessionCount = async () => (await db().select().from(session)).length

describe.each(SOCIAL_PROVIDERS)('connecting %s', (provider: SocialProvider) => {
  it('adds it to the signed-in account, whatever its email, storing no token and changing nothing else', async () => {
    const me = await member()
    const sessions = await sessionCount()
    fakeProvider(provider, WORK)
    const { start, callback } = await connect(provider, me.cookie)
    expect(start.status).toBe(200)
    expect(await start.json()).toMatchObject({ redirect: true, url: expect.stringContaining('state=') })
    expect(start.headers.get('cache-control')).toBe('no-store')

    expect(callback!.status).toBe(302)
    expect(callback!.headers.get('location')).toBe('/after')
    expect(await sessionCount()).toBe(sessions)
    expect(await providersOfUser(me.id)).toEqual(['credential', provider])
    expect(await userCount()).toBe(1)
    expect((await db().select().from(user))[0]).toMatchObject({ email: 'maya@x.io', name: 'Maya Rosen', emailVerified: false, image: null })
    await expectNoTokens()

    // and that provider account now signs into this account, still without touching its email
    expectSignedIn((await socialFlow(app, provider)).callback)
    expect(await userCount()).toBe(1)
    expect((await db().select().from(user))[0]).toMatchObject({ email: 'maya@x.io', emailVerified: false })
    await expectNoTokens()
  })

  it('refuses a provider account that belongs to another person', async () => {
    fakeProvider(provider, MAYA)
    await socialFlow(app, provider, JOIN)
    const other = await member('Omar Haddad', 'omar@x.io')
    const { callback } = await connect(provider, other.cookie)
    expectRefused(callback, 'account_already_linked_to_different_user', '/welcome')
    expect(await providersOfUser(other.id)).toEqual(['credential'])
    expect(await accounts()).toHaveLength(2)
  })

  it('refuses an unverified provider email', async () => {
    const me = await member()
    fakeProvider(provider, { ...WORK, verified: false })
    const { callback } = await connect(provider, me.cookie)
    expectRefused(callback, 'unable_to_link_account', '/welcome')
    expect(await providersOfUser(me.id)).toEqual(['credential'])
  })

  it.each(['callbackURL', 'errorCallbackURL'])('refuses a connect whose %s leaves the app', async (field) => {
    const me = await member()
    fakeProvider(provider, WORK)
    const { start } = await connect(provider, me.cookie, { body: { [field]: 'https://evil.test' } })
    expect(start.status).toBe(403)
    expect(await db().select().from(verification)).toHaveLength(0)
  })
})

describe('connecting needs the session that started it', () => {
  it('answers 401 with no session, and stores no state', async () => {
    const { start, callback } = await socialFlow(app, 'github', { path: '/link-social' })
    expect(start.status).toBe(401)
    expect((await errorOf(start)).code).toBe('unauthenticated')
    expect(callback).toBeUndefined()
    expect(await db().select().from(verification)).toHaveLength(0)
  })

  it('takes no link target from the client, signed in or not', async () => {
    const victim = await member()
    const forged = { additionalData: { link: { userId: victim.id, email: 'maya@x.io' } } }
    fakeProvider('github', WORK)
    // signed out, on the sign-in route: no link, and Sign in creates nothing
    expectRefused((await socialFlow(app, 'github', { body: forged })).callback, 'signup_disabled', '/welcome')
    expect(await providersOfUser(victim.id)).toEqual(['credential'])
    // signed in as someone else, on the link route: it goes to the caller
    const other = await member('Omar Haddad', 'omar@x.io')
    expect((await connect('github', other.cookie, { body: forged })).callback!.headers.get('location')).toBe('/after')
    expect(await providersOfUser(victim.id)).toEqual(['credential'])
    expect(await providersOfUser(other.id)).toEqual(['credential', 'github'])
  })

  it('refuses a callback in a browser that did not start the connect', async () => {
    const me = await member()
    fakeProvider('github', WORK)
    const start = await app.authFetch('/api/auth/link-social', { cookie: me.cookie, body: { provider: 'github', callbackURL: '/after' } })
    const { url } = (await start.json()) as { url: string }
    const callback = await app.authFetch(`/api/auth/callback/github?code=fake-code&state=${new URL(url).searchParams.get('state')}`)
    expect(location(callback).searchParams.get('error')).toBe('state_mismatch')
    expect(await providersOfUser(me.id)).toEqual(['credential'])
  })

  const revocations: [string, (me: { id: string; cookie: string }, admin: string) => Promise<Response>, number][] = [
    ['the person signs out', (me) => app.authFetch('/api/auth/sign-out', { cookie: me.cookie, body: {} }), 200],
    ['an admin blocks the person', (me, admin) => app.dataFetch(`/api/data/admin/accounts/${me.id}/block`, { method: 'POST', cookie: admin }), 204],
    [
      'an admin resets the password',
      (me, admin) => app.dataFetch(`/api/data/admin/accounts/${me.id}/password`, { cookie: admin, body: { newPassword: 'brand-new-pass' } }),
      204,
    ],
  ]

  it.each(revocations)('adds no account when %s while the provider page is open', async (_label, revoke, status) => {
    const admin = await member('Owner Person', 'owner@x.io')
    const me = await member()
    fakeProvider('github', WORK)
    let revoked = 0
    const { callback } = await connect('github', me.cookie, {
      beforeCallback: async () => {
        revoked = (await revoke(me, admin.cookie)).status
      },
    })
    expect(revoked).toBe(status)
    expectRefused(callback, 'unable_to_link_account', '/welcome')
    expect(await providersOfUser(me.id)).toEqual(['credential'])
  })
})

describe('GET /api/auth/list-accounts', () => {
  const list = (cookie?: string) => app.authFetch('/api/auth/list-accounts', cookie ? { cookie } : {})

  it('names the signed-in person\'s sign-in methods and nothing else', async () => {
    const me = await member()
    await member('Omar Haddad', 'omar@x.io')
    fakeProvider('github', WORK)
    await connect('github', me.cookie)
    const res = await list(me.cookie)
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await res.json()).toStrictEqual([{ providerId: 'credential' }, { providerId: 'github' }])
  })

  it('names a provider once, however many of its accounts are connected', async () => {
    const me = await member()
    for (const id of ['3003', '4004']) {
      fakeProvider('github', { ...WORK, id })
      await connect('github', me.cookie)
    }
    expect(await providersOfUser(me.id)).toEqual(['credential', 'github', 'github'])
    expect(await (await list(me.cookie)).json()).toStrictEqual([{ providerId: 'credential' }, { providerId: 'github' }])
  })

  it('answers 401 signed out and 405 to a POST', async () => {
    const res = await list()
    expect(res.status).toBe(401)
    expect((await errorOf(res)).code).toBe('unauthenticated')
    expect((await app.authFetch('/api/auth/list-accounts', { body: {} })).status).toBe(405)
  })
})
