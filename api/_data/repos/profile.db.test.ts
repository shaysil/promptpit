import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { DataError } from '../../../shared/domain/errors.ts'
import { alertPrefs, profiles, user } from '../../_db/schema.ts'
import { createTestDb, resetTestDb } from '../../_test/db.ts'
import { makeUser } from '../../_test/factories.ts'
import { ensureProfile, getSessionInfo, updateProfile, uniqueViolation } from './profile.ts'

type Handle = Awaited<ReturnType<typeof createTestDb>>
let handle: Handle
beforeAll(async () => {
  handle = await createTestDb()
})
afterAll(async () => {
  await handle.drop()
})
beforeEach(async () => {
  await resetTestDb(handle)
})

const db = () => handle.db

/** A user row with no profile, as left by a sign-up whose profile step failed. */
async function bareUser(id: string, name: string, email: string) {
  await db().insert(user).values({ id, name, email })
  return { id, name, email }
}

describe('ensureProfile', () => {
  it('creates the profile, the alert prefs and is idempotent', async () => {
    const person = await bareUser('u1', 'Maya Rosen', 'maya@x.io')
    await ensureProfile(db(), person)
    await ensureProfile(db(), person)
    const rows = await db().select().from(profiles)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ userId: 'u1', handle: 'maya-rosen', onboardedAt: null, isSeed: false })
    expect(await db().select().from(alertPrefs)).toHaveLength(1)
  })

  it('walks maya-rosen, maya-rosen-2, maya-rosen-3 for the same name', async () => {
    for (const n of [1, 2, 3]) await ensureProfile(db(), await bareUser(`u${n}`, 'Maya Rosen', `m${n}@x.io`))
    expect((await db().select({ h: profiles.handle }).from(profiles)).map((r) => r.h).sort()).toEqual(['maya-rosen', 'maya-rosen-2', 'maya-rosen-3'])
  })

  it('derives the handle from the email for a name with no Latin letters', async () => {
    await ensureProfile(db(), await bareUser('u1', 'מאיה כהן', 'maya.cohen@x.io'))
    expect((await db().select().from(profiles))[0]!.handle).toBe('maya-cohen')
  })

  it('gives up with handle_taken after 20 attempts', async () => {
    const taken = await Promise.all(
      Array.from({ length: 20 }, async (_, i) => makeUser(db(), { id: `t${i}`, handle: i === 0 ? 'zed-quartz' : `zed-quartz-${i + 1}` })),
    )
    expect(taken).toHaveLength(20)
    const person = await bareUser('late', 'Zed Quartz', 'zed@x.io')
    await expect(ensureProfile(db(), person)).rejects.toMatchObject({ code: 'conflict', reason: 'handle_taken' })
    expect(await db().select().from(profiles).where(eq(profiles.userId, 'late'))).toHaveLength(0)
  })
})

describe('getSessionInfo', () => {
  it('creates a missing profile (the repair path) and reports onboarding', async () => {
    await bareUser('u1', 'Maya Rosen', 'maya@x.io')
    const info = await getSessionInfo(db(), 'u1')
    expect(info).toMatchObject({ email: 'maya@x.io', onboarded: false, user: { id: 'u1', handle: 'maya-rosen', role: 'member' } })
    expect(Object.keys(info).sort()).toEqual(['email', 'onboarded', 'user'])
  })

  it('treats an unknown person as unauthenticated', async () => {
    await expect(getSessionInfo(db(), 'ghost')).rejects.toMatchObject({ code: 'unauthenticated' })
  })

  it('reads role admin from a single role and from a comma list', async () => {
    const admin = await makeUser(db(), { role: 'admin' })
    expect((await getSessionInfo(db(), admin.id)).user.role).toBe('member') // not verified (SEC.1)
    await db().update(user).set({ emailVerified: true }).where(eq(user.id, admin.id))
    expect((await getSessionInfo(db(), admin.id)).user.role).toBe('admin')
    await db().update(user).set({ role: 'user,admin' }).where(eq(user.id, admin.id))
    expect((await getSessionInfo(db(), admin.id)).user.role).toBe('admin')
    await db().update(user).set({ role: 'user' }).where(eq(user.id, admin.id))
    expect((await getSessionInfo(db(), admin.id)).user.role).toBe('member')
  })
})

describe('updateProfile', () => {
  it('lowercases the handle, trims, clears optional fields with "" and renames the person', async () => {
    const me = await makeUser(db(), { handle: 'old-handle', bio: 'bio', website: 'https://x.io', githubUsername: 'octocat' })
    const updated = await updateProfile(db(), me.id, { handle: ' New-Handle ', displayName: ' New Name ', bio: '', website: '', githubUsername: 'mona', locale: 'he' })
    expect(updated).toMatchObject({ id: me.id, handle: 'new-handle', displayName: 'New Name', githubUsername: 'mona', locale: 'he' })
    expect(updated.bio).toBeUndefined()
    expect(updated.website).toBeUndefined()
  })

  it('reports a handle somebody else holds as conflict/handle_taken, changing nothing', async () => {
    await makeUser(db(), { handle: 'taken' })
    const me = await makeUser(db(), { handle: 'mine', bio: 'keep' })
    const error = await updateProfile(db(), me.id, { handle: 'TAKEN', bio: 'changed' }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(DataError)
    expect(error).toMatchObject({ code: 'conflict', reason: 'handle_taken' })
    const [row] = await db().select().from(profiles).where(eq(profiles.userId, me.id))
    expect(row).toMatchObject({ handle: 'mine', bio: 'keep' })
  })

  it('may keep its own handle', async () => {
    const me = await makeUser(db(), { handle: 'mine' })
    expect((await updateProfile(db(), me.id, { handle: 'mine' })).handle).toBe('mine')
  })

  it('rejects invalid patches (reserved handle, unknown key) as invalid and an unknown person as not_found', async () => {
    const me = await makeUser(db())
    await expect(updateProfile(db(), me.id, { handle: 'me' })).rejects.toMatchObject({ code: 'invalid' })
    await expect(updateProfile(db(), me.id, { role: 'admin' } as never)).rejects.toMatchObject({ code: 'invalid' })
    await expect(updateProfile(db(), 'ghost', { bio: 'x' })).rejects.toMatchObject({ code: 'not_found' })
  })

  it('onboard stamps onboarded_at once', async () => {
    const me = await makeUser(db(), { onboarded: false })
    const first = new Date('2026-12-07T10:00:00.000Z')
    await updateProfile(db(), me.id, { bio: 'a' }, { onboard: true, now: first })
    await updateProfile(db(), me.id, { bio: 'b' }, { onboard: true, now: new Date('2026-12-08T10:00:00.000Z') })
    const [row] = await db().select().from(profiles).where(eq(profiles.userId, me.id))
    expect(row!.onboardedAt).toEqual(first)
  })
})

describe('uniqueViolation', () => {
  it('finds a 23505 through Drizzle cause chains and ignores other errors', () => {
    expect(uniqueViolation({ cause: { code: '23505', constraint: 'profiles_handle_unique' } })).toEqual({ constraint: 'profiles_handle_unique' })
    expect(uniqueViolation({ code: '23505' })).toEqual({ constraint: '' })
    expect(uniqueViolation({ cause: { code: '23503' } })).toBeUndefined()
    expect(uniqueViolation(new Error('x'))).toBeUndefined()
    expect(uniqueViolation(undefined)).toBeUndefined()
  })
})
