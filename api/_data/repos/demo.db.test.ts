// The demo tools' server side (PLAN M2.12, SPEC §6.11): act as, simulate activity, reset. Real Better Auth on a test
// database; the routes and their 404 gate are in routes/dev.db.test.ts.
import { and, eq, isNull, or, sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { comments, friendRequests, friendships, likes, media, notifications, posts, session, user } from '../../_db/schema.ts'
import { applyWelcomePackage, hasImages, SEED_MEDIA_FILES, SEED_POSTS, SEED_USERS, seed, U, unseed, WELCOME_PACKAGE } from '../../_db/seed/index.ts'
import { createTestDb, resetTestDb } from '../../_test/db.ts'
import { makePost, makeUser } from '../../_test/factories.ts'
import { recordingPublisher } from '../../_realtime/publisher.ts'
import { MemoryBlobStore } from '../../_test/memory-blob-store.ts'
import { createTestApp, type TestApp } from '../../_test/request.ts'
import { createCommentsServer } from './comments.ts'
import { createDemoServer } from './demo.ts'
import { seedReactionFor } from '../../_db/seed/reactions.ts'
import { createLikesServer } from './likes.ts'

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

const NOW = new Date('2026-12-07T12:00:00.000Z')
const SEED_IDS = new Set(SEED_USERS.map((p) => p.id))
const db = () => handle.db

/** A fixed sequence, so a run always picks the same people and posts. */
function fixedRng(): () => number {
  const values = [0.1, 0.7, 0.35, 0.9, 0.5, 0.2, 0.85, 0.05, 0.6, 0.45]
  let i = 0
  return () => values[i++ % values.length]!
}
const demo = (rng?: () => number) => createDemoServer(db(), { auth: app.auth, now: () => NOW, ...(rng ? { rng } : {}) })
const seedPerson = (id: string) => ({ userId: id, email: `${id}@seed.promptpit.invalid`, role: 'member' as const })

const unreadRows = async (recipientId: string) =>
  (await db().select({ n: sql<number>`count(*)::int` }).from(notifications).where(and(eq(notifications.recipientId, recipientId), isNull(notifications.readAt))))[0]!.n

describe('actAs', () => {
  it('returns a Set-Cookie for a new session of that person, which the session check accepts', async () => {
    await seed(db(), NOW)
    const headers = await demo().actAs(U.omar)
    const cookie = headers.get('set-cookie')!
    expect(cookie).toMatch(/^better-auth\.session_token=[^;]+;/)
    expect(cookie).toContain('HttpOnly')
    expect(cookie).toContain('SameSite=Lax')
    expect(cookie).toContain('Path=/')
    const rows = await db().select().from(session).where(eq(session.userId, U.omar))
    expect(rows).toHaveLength(1)
    const me = await app.dataFetch('/api/data/me', { cookie: cookie.split(';')[0]! })
    expect(me.status).toBe(200)
    expect(((await me.json()) as { data: { user: { id: string } } }).data.user.id).toBe(U.omar)
  })

  it('rejects an unknown person with not_found and creates no session', async () => {
    await seed(db(), NOW)
    await expect(demo().actAs('nobody')).rejects.toMatchObject({ code: 'not_found' })
    expect(await db().select().from(session)).toHaveLength(0)
  })
})

describe('simulate', () => {
  it('publishes like the real people: the target hears alert.changed with their unread count (RC.10)', async () => {
    await seed(db(), NOW)
    const rec = Object.assign(recordingPublisher(), { onlineFriends: async () => [] as string[], isMember: async () => true })
    await createDemoServer(db(), { auth: app.auth, now: () => NOW, rng: fixedRng(), hub: () => rec }).simulate(U.dana)
    const heard = rec.calls.filter((c) => c.op === 'publish' && c.event.t === 'alert.changed' && c.recipientId === U.dana)
    expect(heard.length).toBeGreaterThan(0)
    const last = heard.at(-1)!
    expect(last).toMatchObject({ event: { t: 'alert.changed', unread: await unreadRows(U.dana) } })
    expect(rec.events.some((e) => e.t === 'post.counts')).toBe(true)
  })

  it('has seeded people like, comment and send a request to Dana: at least 3 actions and a new unread alert', async () => {
    await seed(db(), NOW)
    const before = await unreadRows(U.dana)
    const notesBefore = new Set((await db().select({ id: notifications.id }).from(notifications)).map((r) => r.id))

    const actions = await demo(fixedRng()).simulate(U.dana)

    expect(actions).toBeGreaterThanOrEqual(3)
    expect(await unreadRows(U.dana)).toBeGreaterThan(before)
    // Every actor of Dana's alerts (old and new) is a seed person, and the new rows are real (not seed) content.
    const rows = await db().select().from(notifications).where(eq(notifications.recipientId, U.dana))
    for (const row of rows) for (const actor of row.actorIds) expect(SEED_IDS.has(actor), actor).toBe(true)
    const fresh = rows.filter((r) => !notesBefore.has(r.id))
    for (const row of fresh) expect(row.isSeed).toBe(false)
    // Counters still equal the rows on Dana's posts.
    const mine = await db().select().from(posts).where(eq(posts.authorId, U.dana))
    for (const post of mine) {
      const [l] = await db().select({ n: sql<number>`count(*)::int` }).from(likes).where(eq(likes.postId, post.id))
      const [c] = await db().select({ n: sql<number>`count(*)::int` }).from(comments).where(eq(comments.postId, post.id))
      expect(post.likeCount).toBe(l!.n)
      expect(post.commentCount).toBe(c!.n)
    }
  })

  it('simulated likes carry the reaction the seed rule gives their post and person, and the counters stay equal to the rows (UX.3)', async () => {
    await seed(db(), NOW)
    const before = new Set((await db().select({ p: likes.postId, u: likes.userId }).from(likes)).map((r) => `${r.p}:${r.u}`))
    await demo(fixedRng()).simulate(U.dana)
    const fresh = (await db().select().from(likes)).filter((r) => !before.has(`${r.postId}:${r.userId}`))
    expect(fresh.length).toBeGreaterThan(0)
    for (const row of fresh) expect(row.reaction).toBe(seedReactionFor(`${row.postId}:${row.userId}`))
  })

  it('acts only as seed people, never as the target or a local account', async () => {
    await seed(db(), NOW)
    const local = await makeUser(db(), { displayName: 'Local Person' })
    await makePost(db(), local.id)
    const actions = await demo(fixedRng()).simulate(local.id)
    expect(actions).toBeGreaterThanOrEqual(3)
    const likers = await db().select({ userId: likes.userId }).from(likes).innerJoin(posts, eq(posts.id, likes.postId)).where(eq(posts.authorId, local.id))
    expect(likers.length).toBeGreaterThan(0)
    for (const { userId } of likers) expect(SEED_IDS.has(userId)).toBe(true)
  })

  it('rejects an unknown target with not_found', async () => {
    await seed(db(), NOW)
    await expect(demo(fixedRng()).simulate('nobody')).rejects.toMatchObject({ code: 'not_found' })
  })
})

describe('reset', () => {
  it('still closes the seed sockets and reseeds when the bucket refuses the object delete, and logs only the error name', async () => {
    class Failing extends MemoryBlobStore {
      override async delete(): Promise<void> {
        throw Object.assign(new Error('SECRET-DETAIL'), { name: 'AccessDenied' })
      }
    }
    const blobs = new Failing()
    await seed(db(), NOW, { blobs })
    // An image a seed person owns that is not part of the seed (sent while acted as them): its objects must go, and the delete fails.
    await db().insert(media).values({ id: 'extra-image', ownerId: U.maya, kind: 'message', mime: 'image/webp', width: 10, height: 10, bytes: 5, status: 'ready', thumb: 'none', attachedAt: NOW })
    const rec = Object.assign(recordingPublisher(), { onlineFriends: async () => [] as string[], isMember: async () => true })
    const logged: string[] = []
    const spy = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => void logged.push(args.join(' ')))
    try {
      const inserted = await createDemoServer(db(), { auth: app.auth, now: () => NOW, hub: () => rec, blobs: () => blobs }).reset()
      expect(inserted).toBeGreaterThan(0)
    } finally {
      spy.mockRestore()
    }
    expect(rec.calls.some((c) => c.op === 'closeUser' && (c as { userId?: string }).userId === U.maya)).toBe(true)
    expect(await db().select({ id: posts.id }).from(posts).where(eq(posts.isSeed, true))).toHaveLength(SEED_POSTS.length)
    expect(await db().select({ id: media.id }).from(media).where(eq(media.isSeed, true))).toHaveLength(SEED_MEDIA_FILES.length)
    expect(blobs.keys()).toHaveLength(SEED_MEDIA_FILES.length * 2) // the new seed objects were not deleted
    const line = logged.find((l) => l.includes('image objects not deleted'))
    expect(line).toContain('AccessDenied')
    expect(line).toContain('media:orphans')
    expect(logged.join('\n')).not.toContain('SECRET-DETAIL')
  })

  it('with no blob store logs how many images keep their objects', async () => {
    const blobs = new MemoryBlobStore()
    await seed(db(), NOW, { blobs })
    const logged: string[] = []
    const spy = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => void logged.push(args.join(' ')))
    try {
      await demo().reset()
    } finally {
      spy.mockRestore()
    }
    expect(logged.join('\n')).toContain(`${SEED_MEDIA_FILES.length} images stay in the bucket`)
  })

  it('gives each local account its welcome package again: the seed friends and the pending request', async () => {
    await seed(db(), NOW)
    const local = await makeUser(db(), { displayName: 'Local Person' })
    await applyWelcomePackage(db(), local.id, NOW)
    const friendsOf = async () =>
      (await db().select().from(friendships).where(or(eq(friendships.userA, local.id), eq(friendships.userB, local.id))))
        .map((f) => (f.userA === local.id ? f.userB : f.userA))
        .sort()
    const pendingTo = async () =>
      (await db().select().from(friendRequests).where(and(eq(friendRequests.toId, local.id), eq(friendRequests.status, 'pending')))).map((r) => r.fromId)
    expect(await friendsOf()).toEqual([...WELCOME_PACKAGE.friends].sort())
    await unseed(db())
    expect(await friendsOf()).toEqual([])

    await demo().reset()

    expect(await friendsOf()).toEqual([...WELCOME_PACKAGE.friends].sort())
    expect(await pendingTo()).toEqual([WELCOME_PACKAGE.requestFrom])
    const alerts = await db().select().from(notifications).where(and(eq(notifications.recipientId, local.id), eq(notifications.type, 'friend_request')))
    expect(alerts).toHaveLength(1)
  })

  it('restores the seed posts after some were deleted; a local account and its post remain', async () => {
    await seed(db(), NOW)
    const local = await makeUser(db(), { displayName: 'Local Person' })
    const own = await makePost(db(), local.id)
    await db().delete(posts).where(eq(posts.id, SEED_POSTS[0]!.id))
    await db().delete(posts).where(eq(posts.id, SEED_POSTS[1]!.id))

    const inserted = await demo().reset()

    expect(inserted).toBeGreaterThan(0)
    const seedPosts = await db().select({ id: posts.id }).from(posts).where(eq(posts.isSeed, true))
    expect(seedPosts).toHaveLength(SEED_POSTS.filter((p) => !hasImages(p)).length) // no blob store here: the image posts are left out
    expect(await db().select().from(posts).where(eq(posts.id, own.id))).toHaveLength(1)
    expect(await db().select({ id: user.id }).from(user).where(eq(user.id, local.id))).toEqual([{ id: local.id }])
  })
})

describe('account deletion recounts the posts that stay (M2.8 review)', () => {
  it('unseed: likes and comments of seed people on a local post leave like_count and comment_count equal to the rows', async () => {
    await seed(db(), NOW)
    const local = await makeUser(db(), { displayName: 'Local Person' })
    const own = await makePost(db(), local.id)
    const likesServer = createLikesServer(db(), { now: () => NOW })
    const commentsServer = createCommentsServer(db(), { now: () => NOW })
    await likesServer.like(seedPerson(U.omar), own.id)
    await likesServer.like(seedPerson(U.maya), own.id)
    await commentsServer.add(seedPerson(U.yael), own.id, 'Nice one')
    await commentsServer.add({ userId: local.id, email: 'x@test.invalid', role: 'member' }, own.id, 'Thanks')
    let [row] = await db().select().from(posts).where(eq(posts.id, own.id))
    expect([row!.likeCount, row!.commentCount]).toEqual([2, 2])

    await unseed(db())

    ;[row] = await db().select().from(posts).where(eq(posts.id, own.id))
    expect([row!.likeCount, row!.commentCount]).toEqual([0, 1])
  })

  it('reset: the same recount, then the seed comes back', async () => {
    await seed(db(), NOW)
    const local = await makeUser(db(), { displayName: 'Local Person' })
    const own = await makePost(db(), local.id)
    await createLikesServer(db(), { now: () => NOW }).like(seedPerson(U.omar), own.id)
    await createCommentsServer(db(), { now: () => NOW }).add(seedPerson(U.omar), own.id, 'Nice one')

    await demo().reset()

    const [row] = await db().select().from(posts).where(eq(posts.id, own.id))
    expect([row!.likeCount, row!.commentCount]).toEqual([0, 0])
  })
})
