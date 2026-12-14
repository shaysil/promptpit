// People routes (PLAN M2.9, SPEC §6.8, §6.9; Review focus 9).
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { DATA_ROUTES } from '../../../shared/data-api.ts'
import type { User } from '../../../shared/domain/types.ts'
import { newId } from '../../../shared/domain/ids.ts'
import { mediaKey } from '../../../shared/rules/media.ts'
import { media, profiles, user } from '../../_db/schema.ts'
import { clearContent, client, signUpCast, type Person } from '../../_test/cast.ts'
import { createTestDb } from '../../_test/db.ts'
import { befriend } from '../../_test/factories.ts'
import { createTestApp, type TestApp } from '../../_test/request.ts'

type Handle = Awaited<ReturnType<typeof createTestDb>>
let handle: Handle
let app: TestApp
let maya: Person, ben: Person, adi: Person
let as: (p: Person) => ReturnType<typeof client>

beforeAll(async () => {
  handle = await createTestDb()
  app = createTestApp(handle.db)
  ;[maya, ben, adi] = (await signUpCast(app, ['Maya', 'ben Reader', 'Adi Admin'], 2)) as [Person, Person, Person]
  as = (p) => client(app, p.cookie)
})
afterAll(async () => {
  await handle.drop()
})
beforeEach(async () => {
  await clearContent(handle.db)
  await handle.db.update(profiles).set({ avatarMediaId: null })
  await handle.db.delete(media)
  await app.blobs.delete(app.blobs.keys())
})

const profileOf = async (id: string) => (await handle.db.select().from(profiles).where(eq(profiles.userId, id)))[0]!

describe('GET /users', () => {
  it('lists everyone by display name, ignoring case, without emails', async () => {
    const res = await as(maya)<User[]>('GET', DATA_ROUTES.users())
    expect(res.status).toBe(200)
    expect(res.data.map((u) => u.displayName)).toEqual(['Adi Admin', 'ben Reader', 'Maya'])
    expect(res.text).not.toMatch(/email|@x\.io/)
  })

  it('marks a blocked account (SPEC §6.12) and keeps it in the list, so its posts and mentions still resolve', async () => {
    await handle.db.update(user).set({ banned: true }).where(eq(user.id, ben.id))
    try {
      const res = await as(maya)<User[]>('GET', DATA_ROUTES.users())
      expect(res.data.map((u) => [u.id, u.blocked])).toEqual([
        [adi.id, undefined],
        [ben.id, true],
        [maya.id, undefined],
      ])
      expect((await as(maya)<User>('GET', DATA_ROUTES.user(ben.id))).data.blocked).toBe(true)
    } finally {
      await handle.db.update(user).set({ banned: false }).where(eq(user.id, ben.id))
    }
    expect((await as(maya)<User>('GET', DATA_ROUTES.user(ben.id))).data).not.toHaveProperty('blocked')
  })

  it('gets one person by id, and 404 for an unknown id', async () => {
    const res = await as(maya)<User>('GET', DATA_ROUTES.user(ben.id))
    expect(res.data).toMatchObject({ id: ben.id, handle: 'ben-reader', role: 'member' })
    expect(res.text).not.toMatch(/email|@x\.io/)
    expect((await as(maya)('GET', DATA_ROUTES.user('nobody'))).status).toBe(404)
  })

  it('finds by handle without regard to case', async () => {
    const res = await as(ben)<User>('GET', DATA_ROUTES.userByHandle('Maya'))
    expect(res.status).toBe(200)
    expect(res.data).toMatchObject({ id: maya.id, handle: 'maya' })
    expect(res.text).not.toMatch(/email|@x\.io/)
    expect((await as(ben)('GET', DATA_ROUTES.userByHandle('nobody'))).status).toBe(404)
  })

  it('treats the handles `posts` and `friends` as handles, not as routes under a user id', async () => {
    for (const name of ['posts', 'friends', 'friend-ids']) {
      const res = await as(ben)('GET', DATA_ROUTES.userByHandle(name))
      expect(res.status, name).toBe(404)
      expect(res.error?.message).toBe('Person not found')
    }
  })

  it('lists a person’s friends and friend ids', async () => {
    await befriend(handle.db, maya.id, ben.id)
    await befriend(handle.db, maya.id, adi.id)
    const friends = await as(ben)<User[]>('GET', DATA_ROUTES.userFriends(maya.id))
    expect(friends.data.map((u) => u.id)).toEqual([adi.id, ben.id])
    expect(friends.text).not.toMatch(/email|@x\.io/)
    const ids = await as(ben)<string[]>('GET', DATA_ROUTES.userFriendIds(maya.id))
    expect([...ids.data].sort()).toEqual([adi.id, ben.id].sort())
    expect((await as(ben)<string[]>('GET', DATA_ROUTES.userFriendIds(ben.id))).data).toEqual([maya.id])
    expect((await as(ben)('GET', DATA_ROUTES.userFriends('nobody'))).status).toBe(404)
    expect((await as(ben)('GET', DATA_ROUTES.userFriendIds('nobody'))).status).toBe(404)
  })
})

describe('PATCH /users/:id', () => {
  it('updates your own profile, and an empty githubUsername clears it', async () => {
    const set = await as(maya)<User>('PATCH', DATA_ROUTES.user(maya.id), { bio: 'hi', githubUsername: 'octocat' })
    expect(set.status).toBe(200)
    expect(set.data).toMatchObject({ id: maya.id, bio: 'hi', githubUsername: 'octocat' })
    expect(set.text).not.toMatch(/email|@x\.io/)
    const cleared = await as(maya)<User>('PATCH', DATA_ROUTES.user(maya.id), { githubUsername: '' })
    expect(cleared.data.githubUsername).toBeUndefined()
    expect((await profileOf(maya.id)).githubUsername).toBeNull()
  })

  it('refuses a 161 character bio and unknown fields', async () => {
    const res = await as(maya)('PATCH', DATA_ROUTES.user(maya.id), { bio: 'x'.repeat(161) })
    expect(res.status).toBe(400)
    expect((await as(maya)('PATCH', DATA_ROUTES.user(maya.id), { role: 'admin' })).status).toBe(400)
  })

  it('answers 409 handle_taken for somebody else’s handle', async () => {
    const res = await as(maya)('PATCH', DATA_ROUTES.user(maya.id), { handle: 'Ben-Reader' })
    expect(res.status).toBe(409)
    expect(res.error).toMatchObject({ code: 'conflict', reason: 'handle_taken' })
    expect((await profileOf(maya.id)).handle).toBe('maya')
  })

  it('is 403 for anyone else, admin included, and changes nothing', async () => {
    const before = await profileOf(ben.id)
    for (const actor of [maya, adi]) {
      const res = await as(actor)('PATCH', DATA_ROUTES.user(ben.id), { bio: 'hacked', displayName: 'Hacked' })
      expect(res.status).toBe(403)
    }
    expect(await profileOf(ben.id)).toEqual(before)
    expect((await as(maya)<User>('GET', DATA_ROUTES.user(ben.id))).data.displayName).toBe('ben Reader')
  })
})

describe('PATCH /users/:id avatarMediaId (PLAN IM.10, IM-spec §2)', () => {
  /** A ready avatar upload of `p`, in the table and the bucket. */
  async function avatar(p: Person): Promise<string> {
    const id = newId()
    await handle.db.insert(media).values({ id, ownerId: p.id, kind: 'avatar', mime: 'image/webp', width: 256, height: 256, bytes: 900, status: 'ready', thumb: 'unknown', isSeed: false })
    await app.blobs.put(mediaKey(id), new Uint8Array([1]), 'image/webp', 'unattached')
    return id
  }

  it('sets, replaces and removes the photo over HTTP, and the person carries the id', async () => {
    const first = await avatar(maya)
    const set = await as(maya)<User>('PATCH', DATA_ROUTES.user(maya.id), { avatarMediaId: first })
    expect(set.status).toBe(200)
    expect(set.data.avatarMediaId).toBe(first)
    expect((await as(ben)<User>('GET', DATA_ROUTES.user(maya.id))).data.avatarMediaId).toBe(first)
    expect(app.blobs.stateOf(mediaKey(first))).toBe('attached')
    // every member may read an attached avatar
    expect((await app.dataFetch(DATA_ROUTES.media(first), { cookie: ben.cookie })).status).toBe(302)
    const second = await avatar(maya)
    expect((await as(maya)<User>('PATCH', DATA_ROUTES.user(maya.id), { avatarMediaId: second })).data.avatarMediaId).toBe(second)
    expect(app.blobs.keys()).toEqual([mediaKey(second)])
    const removed = await as(maya)<User>('PATCH', DATA_ROUTES.user(maya.id), { avatarMediaId: null })
    expect(removed.data.avatarMediaId).toBeUndefined()
    expect(app.blobs.keys()).toEqual([])
  })

  it('answers 400 invalid_input for another person\'s image and a missing one, and keeps the photo', async () => {
    const mine = await avatar(maya)
    await as(maya)('PATCH', DATA_ROUTES.user(maya.id), { avatarMediaId: mine })
    for (const id of [await avatar(ben), newId()]) {
      const res = await as(maya)('PATCH', DATA_ROUTES.user(maya.id), { avatarMediaId: id })
      expect(res.status).toBe(400)
      expect(res.error).toMatchObject({ code: 'invalid_input' })
    }
    expect((await profileOf(maya.id)).avatarMediaId).toBe(mine)
  })
})
