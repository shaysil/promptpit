import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { DataError } from '../../../shared/domain/errors.ts'
import { newId } from '../../../shared/domain/ids.ts'
import { mediaKey, thumbKey } from '../../../shared/rules/media.ts'
import { alertPrefs, media, profiles, user } from '../../_db/schema.ts'
import { createTestDb, resetTestDb } from '../../_test/db.ts'
import { makeUser } from '../../_test/factories.ts'
import { MemoryBlobStore } from '../../_test/memory-blob-store.ts'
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

describe('avatarMediaId (PLAN IM.10, IM-spec §2)', () => {
  let blobs: MemoryBlobStore
  beforeEach(() => {
    blobs = new MemoryBlobStore()
  })
  const opts = () => ({ blobs: () => blobs })

  async function avatar(ownerId: string, o: { kind?: 'post' | 'avatar'; status?: 'pending' | 'ready'; thumb?: boolean } = {}): Promise<string> {
    const id = newId()
    await db().insert(media).values({
      id,
      ownerId,
      kind: o.kind ?? 'avatar',
      mime: 'image/webp',
      width: 256,
      height: 256,
      bytes: 900,
      status: o.status ?? 'ready',
      thumb: 'unknown',
      isSeed: false,
    })
    if ((o.status ?? 'ready') === 'ready') {
      await blobs.put(mediaKey(id), new Uint8Array([1, 2]), 'image/webp', 'unattached')
      if (o.thumb) await blobs.put(thumbKey(id), new Uint8Array([3]), 'image/webp', 'unattached')
    }
    return id
  }
  const rowOf = async (id: string) => (await db().select().from(media).where(eq(media.id, id)))[0]

  it('sets the photo: the row is attached, the original and the thumbnail are tagged attached, the person carries the id', async () => {
    const me = await makeUser(db(), { handle: 'ava' })
    const id = await avatar(me.id, { thumb: true })
    const updated = await updateProfile(db(), me.id, { avatarMediaId: id }, opts())
    expect(updated.avatarMediaId).toBe(id)
    expect((await rowOf(id))!.attachedAt).toBeInstanceOf(Date)
    expect(blobs.stateOf(mediaKey(id))).toBe('attached')
    expect(blobs.stateOf(thumbKey(id))).toBe('attached')
    expect((await db().select().from(profiles).where(eq(profiles.userId, me.id)))[0]!.avatarMediaId).toBe(id)
  })

  it('replacing the photo deletes the old row in the transaction and the old objects after it', async () => {
    const me = await makeUser(db(), { handle: 'ava' })
    const first = await avatar(me.id, { thumb: true })
    await updateProfile(db(), me.id, { avatarMediaId: first }, opts())
    const second = await avatar(me.id)
    const updated = await updateProfile(db(), me.id, { avatarMediaId: second }, opts())
    expect(updated.avatarMediaId).toBe(second)
    expect(await rowOf(first)).toBeUndefined()
    expect(blobs.keys()).toEqual([mediaKey(second)])
  })

  it('null removes the photo, its row and its objects; asking again is fine', async () => {
    const me = await makeUser(db(), { handle: 'ava' })
    const id = await avatar(me.id)
    await updateProfile(db(), me.id, { avatarMediaId: id }, opts())
    const updated = await updateProfile(db(), me.id, { avatarMediaId: null }, opts())
    expect(updated.avatarMediaId).toBeUndefined()
    expect(await rowOf(id)).toBeUndefined()
    expect(blobs.keys()).toEqual([])
    await expect(updateProfile(db(), me.id, { avatarMediaId: null }, opts())).resolves.toMatchObject({ handle: 'ava' })
  })

  it('the same id again changes nothing', async () => {
    const me = await makeUser(db(), { handle: 'ava' })
    const id = await avatar(me.id)
    await updateProfile(db(), me.id, { avatarMediaId: id }, opts())
    const spy = vi.spyOn(blobs, 'setStateTag')
    const updated = await updateProfile(db(), me.id, { avatarMediaId: id }, opts())
    expect(updated.avatarMediaId).toBe(id)
    expect(spy).not.toHaveBeenCalled()
    expect(await rowOf(id)).toBeDefined()
  })

  it('refuses another person\'s image, a post image, a pending one, one in use and a missing one, and keeps the old photo and the other fields', async () => {
    const me = await makeUser(db(), { handle: 'ava', bio: 'before' })
    const other = await makeUser(db(), { handle: 'ben' })
    const current = await avatar(me.id)
    await updateProfile(db(), me.id, { avatarMediaId: current }, opts())
    const theirs = await avatar(other.id)
    const post = await avatar(me.id, { kind: 'post' })
    const pending = await avatar(me.id, { status: 'pending' })
    const used = await avatar(other.id)
    await updateProfile(db(), other.id, { avatarMediaId: used }, opts())
    for (const id of [theirs, post, pending, used, newId()]) {
      await expect(updateProfile(db(), me.id, { avatarMediaId: id, bio: 'after' }, opts())).rejects.toMatchObject({ code: 'invalid' })
    }
    const [row] = await db().select().from(profiles).where(eq(profiles.userId, me.id))
    expect(row).toMatchObject({ avatarMediaId: current, bio: 'before' })
    expect(await rowOf(current)).toBeDefined()
    expect(blobs.stateOf(mediaKey(theirs))).toBe('unattached')
  })

  it('a thrown tag call leaves the old photo and the new image unattached', async () => {
    const me = await makeUser(db(), { handle: 'ava' })
    const id = await avatar(me.id)
    vi.spyOn(blobs, 'setStateTag').mockRejectedValueOnce(new Error('bucket down'))
    await expect(updateProfile(db(), me.id, { avatarMediaId: id }, opts())).rejects.toThrow('bucket down')
    expect((await rowOf(id))!.attachedAt).toBeNull()
    expect((await db().select().from(profiles).where(eq(profiles.userId, me.id)))[0]!.avatarMediaId).toBeNull()
  })

  it('a change that fails on another field (a taken handle) leaves the new image untagged and unattached', async () => {
    const me = await makeUser(db(), { handle: 'ava' })
    await makeUser(db(), { handle: 'ben' })
    const id = await avatar(me.id, { thumb: true })
    await expect(updateProfile(db(), me.id, { handle: 'ben', avatarMediaId: id }, opts())).rejects.toMatchObject({ code: 'conflict', reason: 'handle_taken' })
    expect(blobs.stateOf(mediaKey(id))).toBe('unattached')
    expect(blobs.stateOf(thumbKey(id))).toBe('unattached')
    expect((await rowOf(id))!.attachedAt).toBeNull()
  })

  it('refuses to set a photo when no storage is configured (uploads_paused), but removes one without it', async () => {
    const me = await makeUser(db(), { handle: 'ava' })
    const id = await avatar(me.id)
    await expect(updateProfile(db(), me.id, { avatarMediaId: id })).rejects.toMatchObject({ code: 'conflict', reason: 'uploads_paused' })
    expect((await rowOf(id))!.attachedAt).toBeNull()
    await updateProfile(db(), me.id, { avatarMediaId: id }, opts())
    await expect(updateProfile(db(), me.id, { avatarMediaId: null })).resolves.toMatchObject({ handle: 'ava' })
    expect(await rowOf(id)).toBeUndefined()
  })

  it('asks for the store only when the photo changes', async () => {
    const me = await makeUser(db(), { handle: 'ava' })
    const asked = vi.fn(() => blobs)
    await updateProfile(db(), me.id, { bio: 'hi', avatarMediaId: null }, { blobs: asked })
    expect(asked).not.toHaveBeenCalled()
  })

  it('still answers when deleting the old objects throws', async () => {
    const me = await makeUser(db(), { handle: 'ava' })
    const first = await avatar(me.id)
    await updateProfile(db(), me.id, { avatarMediaId: first }, opts())
    vi.spyOn(blobs, 'delete').mockRejectedValue(new Error('secret bucket detail'))
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const updated = await updateProfile(db(), me.id, { avatarMediaId: null }, opts())
    expect(updated.avatarMediaId).toBeUndefined()
    expect(await rowOf(first)).toBeUndefined()
    expect(JSON.stringify(log.mock.calls)).not.toContain('secret bucket detail')
    log.mockRestore()
  })
})
