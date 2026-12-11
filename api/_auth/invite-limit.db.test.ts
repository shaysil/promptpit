// The limit on wrong invite codes under requests that arrive all at once (SPEC §6.2). Real Better Auth on a test
// database; the code comparison is counted through a pass-through spy.
import { like } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { rateLimit, user } from '../_db/schema.ts'
import { createTestDb, resetTestDb } from '../_test/db.ts'
import { TEST_OAUTH } from '../_test/oauth.ts'
import { createTestApp, type TestApp } from '../_test/request.ts'
import { inviteCodeMatches } from './invite.ts'
import { INVITE_FAILURE_MAX, recordInviteFailure } from './lockout.ts'

vi.mock('./invite.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./invite.ts')>()
  return { ...actual, inviteCodeMatches: vi.fn(actual.inviteCodeMatches) }
})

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
  vi.mocked(inviteCodeMatches).mockClear()
})

const IP = '203.0.113.70'
const compared = () => vi.mocked(inviteCodeMatches).mock.calls.length
const counted = async () => (await handle.db.select().from(rateLimit).where(like(rateLimit.key, 'invite-fail:%')))[0]?.count ?? 0
const seedFailures = async (times: number) => {
  for (let i = 0; i < times; i++) await recordInviteFailure(handle.db, IP)
}

const byEmail = (inviteCode: string, i: number) => app.signUp({ email: `p${i}@x.io`, name: `Person ${i}`, inviteCode }, { ip: IP })
const bySocial = (inviteCode: string) =>
  app.authFetch('/api/auth/sign-in/social', {
    ip: IP,
    body: { provider: 'github', callbackURL: '/after', requestSignUp: true, additionalData: { inviteCode } },
  })
const tally = (responses: Response[]) =>
  responses.reduce<Record<number, number>>((all, r) => ({ ...all, [r.status]: (all[r.status] ?? 0) + 1 }), {})

describe('wrong invite codes that arrive all at once', () => {
  it('checks at most 30 of 80, email and social sign-up together; the rest get 429', async () => {
    const responses = await Promise.all(Array.from({ length: 80 }, (_, i) => (i % 2 ? byEmail(`guess-${i}`, i) : bySocial(`guess-${i}`))))
    expect(tally(responses)).toEqual({ 403: INVITE_FAILURE_MAX, 429: 80 - INVITE_FAILURE_MAX })
    expect(compared()).toBe(INVITE_FAILURE_MAX)
    expect(await counted()).toBe(INVITE_FAILURE_MAX)
    const refused = responses.find((r) => r.status === 429)!
    expect(await refused.json()).toEqual({ error: { code: 'rate_limited', message: 'Too many wrong invite codes. Try again later.' } })
    expect(Number(refused.headers.get('retry-after'))).toBeGreaterThan(0)
    expect(Number(refused.headers.get('retry-after'))).toBeLessThanOrEqual(3600)
  }, 45_000)

  it('has room for exactly one more guess after 29', async () => {
    await seedFailures(29)
    const responses = await Promise.all(Array.from({ length: 20 }, (_, i) => (i % 2 ? byEmail(`guess-${i}`, i) : bySocial(`guess-${i}`))))
    expect(tally(responses)).toEqual({ 403: 1, 429: 19 })
    expect(compared()).toBe(1)
    expect(await counted()).toBe(INVITE_FAILURE_MAX)
  })

  it('compares no code over the limit, right or wrong, and says the same to both', async () => {
    await seedFailures(INVITE_FAILURE_MAX)
    const responses = await Promise.all(
      Array.from({ length: 20 }, (_, i) => {
        const code = i < 10 ? 'Cohort-7' : 'wrong'
        return i % 2 ? byEmail(code, i) : bySocial(code)
      }),
    )
    expect(tally(responses)).toEqual({ 429: 20 })
    expect(new Set(await Promise.all(responses.map((r) => r.text()))).size).toBe(1)
    expect(compared()).toBe(0)
    expect(await counted()).toBe(INVITE_FAILURE_MAX)
    expect(await handle.db.select().from(user)).toHaveLength(0)
  })

  it('does not refuse a class signing up together with the right code, even with one guess left', async () => {
    await seedFailures(29)
    const responses = await Promise.all([
      ...Array.from({ length: 10 }, (_, i) => byEmail('Cohort-7', i)),
      ...Array.from({ length: 50 }, () => bySocial('Cohort-7')),
    ])
    expect(tally(responses)).toEqual({ 200: 60 })
    expect(await counted()).toBe(29)
    expect(await handle.db.select().from(user)).toHaveLength(10)
  }, 45_000)
})
