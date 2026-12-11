// The lockout of an email after failed sign-ins, under requests that arrive all at once (SPEC §6.2), and the locks of
// the failure counters. Real Better Auth on a test database; password comparisons are counted on its own `verify`.
import { like } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { rateLimit } from '../_db/schema.ts'
import { createTestDb, resetTestDb } from '../_test/db.ts'
import { createTestApp, type TestApp } from '../_test/request.ts'
import * as lockout from './lockout.ts'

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
  expect((await app.signUp()).status).toBe(200)
})
afterEach(() => {
  vi.restoreAllMocks()
})

const EMAIL = 'maya@x.io'
const RIGHT = 'longenough'
const db = () => handle.db
const signIn = (password: string) => app.signIn(EMAIL, password, { ip: '203.0.113.90' })
const verifySpy = async () => vi.spyOn((await app.auth.$context).password, 'verify')
const rows = (prefix: string) => db().select().from(rateLimit).where(like(rateLimit.key, `${prefix}%`))
const failures = async () => (await rows('signin-fail:'))[0]?.count ?? 0
const open = async () => (await rows('signin-try:')).length
const seedFailures = async (times: number) => {
  for (let i = 0; i < times; i++) expect((await signIn('wrong-password')).status).toBe(401)
}
const tally = (responses: Response[]) =>
  responses.reduce<Record<number, number>>((all, r) => ({ ...all, [r.status]: (all[r.status] ?? 0) + 1 }), {})
const together = (times: number, password: (i: number) => string) => Promise.all(Array.from({ length: times }, (_, i) => signIn(password(i))))
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

describe('passwords that arrive all at once', () => {
  it('compares at most 5 of 15 wrong ones; the rest get 429', async () => {
    const verify = await verifySpy()
    const responses = await together(15, (i) => `guess-number-${i}`)
    expect(tally(responses)).toEqual({ 401: 5, 429: 10 })
    expect(verify).toHaveBeenCalledTimes(5)
    expect(await failures()).toBe(5)
    expect(await open()).toBe(0)
    const refused = responses.find((r) => r.status === 429)!
    expect(await refused.json()).toMatchObject({ error: { code: 'rate_limited' } })
    expect(Number(refused.headers.get('retry-after'))).toBeGreaterThan(0)
  }, 45_000)

  it('compares none over the limit, right or wrong', async () => {
    await seedFailures(5)
    const verify = await verifySpy()
    const responses = await together(10, (i) => (i % 2 ? RIGHT : 'wrong-password'))
    expect(tally(responses)).toEqual({ 429: 10 })
    expect(responses.flatMap((r) => r.headers.getSetCookie())).toEqual([])
    expect(verify).not.toHaveBeenCalled()
  })

  it('does not refuse one person signing in on many devices, even with one try left', async () => {
    await seedFailures(4)
    const responses = await together(12, () => RIGHT)
    expect(tally(responses)).toEqual({ 200: 12 })
    expect(await failures()).toBe(4)
    expect(await open()).toBe(0)
  }, 45_000)
})

describe('a try that does not fail on the password costs nothing', () => {
  it('releases it when the sign-in breaks', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const verify = await verifySpy()
    verify.mockRejectedValue(new Error('hashing broke'))
    for (let i = 0; i < 7; i++) expect((await signIn(RIGHT)).status).toBe(500)
    expect(await failures()).toBe(0)
    expect(await open()).toBe(0)
  })

  it('releases it when Better Auth refuses the request itself', async () => {
    for (let i = 0; i < 7; i++) expect((await app.authFetch('/api/auth/sign-in/email', { body: { email: EMAIL } })).status).toBe(400)
    expect(await failures()).toBe(0)
    expect(await open()).toBe(0)
  })

  it('makes a sixth try wait while five are open, and lets it through when one ends', async () => {
    const held = []
    for (let i = 0; i < 5; i++) held.push(await lockout.claimSignInAttempt(db(), EMAIL))
    let answered = false
    const waiting = signIn(RIGHT).then((r) => {
      answered = true
      return r
    })
    await sleep(500)
    expect(answered).toBe(false)
    await (held[0] as lockout.SignInAttempt).settle(false)
    expect((await waiting).status).toBe(200)
  })

  it('gives up waiting with a refusal, not with another comparison', async () => {
    for (let i = 0; i < 5; i++) await lockout.claimSignInAttempt(db(), EMAIL)
    expect(await lockout.claimSignInAttempt(db(), EMAIL, { waitMs: 200 })).toEqual({ retryAfter: expect.any(Number) })
    expect(await open()).toBe(5)
  })

  it('forgets a try that was never ended (a killed function) after its lease', async () => {
    for (let i = 0; i < 5; i++) await lockout.claimSignInAttempt(db(), EMAIL)
    await db().update(rateLimit).set({ lastRequest: Date.now() - 31_000 }).where(like(rateLimit.key, 'signin-try:%'))
    expect((await signIn(RIGHT)).status).toBe(200)
    expect(await open()).toBe(0)
  })

  it('keeps the address out of the key of a try', async () => {
    await lockout.claimSignInAttempt(db(), EMAIL)
    expect((await rows('signin-try:'))[0]!.key).not.toContain('maya')
  })
})

describe('a lock that is not released', () => {
  /** Holds the advisory lock of `key` on its own connection while `run` is on its way. */
  async function whileHeld(key: string, run: () => Promise<Response>): Promise<number | 'stalled'> {
    const client = await db().$client.connect()
    try {
      await client.query('BEGIN')
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [key])
      const answer = run().then((r) => r.status)
      const first = await Promise.race([answer, sleep(8000).then(() => 'stalled' as const)])
      await client.query('ROLLBACK')
      await answer
      return first
    } finally {
      client.release()
    }
  }

  it.each([
    ['the invite check', 'invite-fail:no-ip', () => app.signUp({ email: 'b@x.io' })],
    ['a sign-in', lockout.failureKey(EMAIL), () => app.signIn(EMAIL, RIGHT)],
  ])('does not leave %s waiting on it', async (_label, key, run) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await whileHeld(key, run)).toBe(500)
  }, 20_000)
})
