import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { listingInputSchema, newPostInputSchema } from '../../shared/domain/schemas.ts'
import { isListable, normalizeTags, primaryActionFor } from '../../shared/rules/market.ts'
import { searchKey } from '../../shared/rules/mentions.ts'
import { mediaKey, thumbKey } from '../../shared/rules/media.ts'
import { mentionIds } from '../../shared/rules/mentions.ts'
import { createChatServer } from '../_data/repos/chat.ts'
import { createNotificationsServer } from '../_data/repos/notifications.ts'
import { createListingEngagementServer } from '../_data/repos/listing-engagement.ts'
import { searchTextOf } from '../_data/repos/listings.ts'
import { createMediaServer } from '../_data/repos/media.ts'
import { MemoryBlobStore } from '../_test/memory-blob-store.ts'
import { createTestDb, resetTestDb } from '../_test/db.ts'
import { befriend, makeListing, makePost, makeUser } from '../_test/factories.ts'
import { toNotification, toPost } from './mappers.ts'
import { account, appMeta, comments, conversationMembers, conversations, friendRequests, friendships, likes, listingRatings, listings, listingSaves, listingUses, media, mentions, messageImages, messages, notifications, posts, profiles, user } from './schema.ts'
import { DEMO_USER_ID, hasImages, SEED_AVATARS, SEED_MEDIA_FILES, SEED_POSTS, SEED_VERSION, SEED_USERS, seed, U, unseed } from './seed/index.ts'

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

const NOW = new Date('2026-12-07T12:00:00.000Z')
const TABLES = ['user', 'profiles', 'posts', 'comments', 'likes', 'friend_requests', 'friendships', 'notifications', 'account', 'conversations', 'conversation_members', 'messages'] as const
const count = async (table: string) => Number((await handle.db.$client.query(`SELECT count(*) AS n FROM "${table}"`)).rows[0].n)
/** The posts a seed with no blob store inserts: every post but the six with images. */
const TEXT_POSTS = SEED_POSTS.filter((p) => !hasImages(p))
const counts = async () => Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t, await count(t)])))

describe('seed', () => {
  it('fills an empty database with 16 users and every seed post without images; a second run inserts nothing', async () => {
    const first = await seed(handle.db, NOW)
    expect(first.inserted).toBeGreaterThan(200)
    expect(first.images).toBe(false)
    expect(await count('user')).toBe(16)
    expect(await count('profiles')).toBe(16)
    expect(await count('posts')).toBe(TEXT_POSTS.length)
    expect(await count('media')).toBe(0)
    const before = await counts()

    const second = await seed(handle.db, new Date(NOW.getTime() + 3_600_000))
    expect(second).toEqual({ inserted: 0, images: false })
    expect(await counts()).toEqual(before)
  })

  it('rejects, and leaves nothing behind, when a real person already holds a seed handle', async () => {
    const real = await makeUser(handle.db, { handle: 'maya-rosen' })
    await expect(seed(handle.db, NOW)).rejects.toThrow()
    expect(await count('user')).toBe(1)
    expect((await handle.db.select().from(user))[0].id).toBe(real.id)
    expect(await count('profiles')).toBe(1)
    expect(await count('posts')).toBe(0)
  })

  it('rejects when a real person already holds a seed email', async () => {
    await makeUser(handle.db, { email: 'maya-rosen@seed.promptpit.invalid' })
    await expect(seed(handle.db, NOW)).rejects.toThrow()
    expect(await count('user')).toBe(1)
  })

  it('records the seed version in app_meta', async () => {
    await seed(handle.db, NOW)
    const [row] = await handle.db.select().from(appMeta).where(eq(appMeta.key, 'seed_version'))
    expect(row.value).toBe(String(SEED_VERSION))
    expect(SEED_VERSION).toBe(6)
  })

  it('coexists with real people: a second run leaves them alone', async () => {
    await seed(handle.db, NOW)
    await makeUser(handle.db)
    expect(await seed(handle.db, NOW)).toEqual({ inserted: 0, images: false })
    expect(await count('user')).toBe(17)
  })

  it('stores posts that map through toPost and pass newPostInputSchema, with no image post (no blob store)', async () => {
    await seed(handle.db, NOW)
    const rows = await handle.db.select().from(posts)
    expect(rows).toHaveLength(TEXT_POSTS.length)
    for (const row of rows) {
      expect(row.type).not.toBe('image')
      const { id, authorId, createdAt, editedAt, likeCount, commentCount, ...input } = toPost(row)
      expect(id).toBe(row.id)
      expect(authorId).toBe(row.authorId)
      expect(createdAt).toBe(row.createdAt.toISOString())
      expect(editedAt).toBeUndefined()
      expect(likeCount).toBe(row.likeCount)
      expect(commentCount).toBe(row.commentCount)
      expect(newPostInputSchema.safeParse(input).success, `post ${row.id}`).toBe(true)
    }
  })

  it('keeps every post counter equal to its rows', async () => {
    await seed(handle.db, NOW)
    const { rows } = await handle.db.$client.query<{ id: string; like_count: number; comment_count: number; likes: string; comments: string }>(
      `SELECT p.id, p.like_count, p.comment_count,
              (SELECT count(*) FROM likes l WHERE l.post_id = p.id) AS likes,
              (SELECT count(*) FROM comments c WHERE c.post_id = p.id) AS comments
       FROM posts p`,
    )
    expect(rows).toHaveLength(TEXT_POSTS.length)
    for (const row of rows) {
      expect(row.like_count, row.id).toBe(Number(row.likes))
      expect(row.comment_count, row.id).toBe(Number(row.comments))
    }
    expect(rows.reduce((sum, r) => sum + r.like_count, 0)).toBeGreaterThan(50)
    expect(rows.reduce((sum, r) => sum + r.comment_count, 0)).toBe(50)
  })

  it('marks every row is_seed, and gives no seed person an account, a GitHub username or the admin role', async () => {
    await seed(handle.db, NOW)
    for (const table of ['profiles', 'posts', 'comments', 'likes', 'friend_requests', 'friendships', 'notifications', 'conversations', 'conversation_members', 'messages']) {
      const { rows } = await handle.db.$client.query(`SELECT count(*) FILTER (WHERE NOT is_seed) AS bad, count(*) AS total FROM ${table}`)
      expect(Number(rows[0].bad), table).toBe(0)
      expect(Number(rows[0].total), table).toBeGreaterThan(0)
    }
    // `user` has no is_seed column (it is Better Auth's table): every user row belongs to a seed profile.
    const orphans = await handle.db.$client.query(`SELECT count(*) AS n FROM "user" u WHERE NOT EXISTS (SELECT 1 FROM profiles p WHERE p.user_id = u.id AND p.is_seed)`)
    expect(Number(orphans.rows[0].n)).toBe(0)
    expect(await count('account')).toBe(0)
    expect((await handle.db.select().from(profiles).where(sql`${profiles.githubUsername} is not null`)).length).toBe(0)
    expect((await handle.db.select().from(user).where(sql`${user.role} is not null`)).length).toBe(0)
    expect((await handle.db.select().from(user)).every((u) => u.email.endsWith('@seed.promptpit.invalid'))).toBe(true)
    expect(SEED_USERS).toHaveLength(16)
  })

  it('gives Dana 5 friends, 2 incoming and 1 outgoing request, and 5 unread alerts (4 about posts and requests, 1 mention in a chat group)', async () => {
    await seed(handle.db, NOW)
    const friends = await handle.db
      .select()
      .from(friendships)
      .where(sql`${friendships.userA} = ${DEMO_USER_ID} or ${friendships.userB} = ${DEMO_USER_ID}`)
    expect(friends).toHaveLength(5)
    const requests = await handle.db.select().from(friendRequests).where(eq(friendRequests.status, 'pending'))
    expect(requests.filter((r) => r.toId === DEMO_USER_ID)).toHaveLength(2)
    expect(requests.filter((r) => r.fromId === DEMO_USER_ID)).toHaveLength(1)
    const mine = (await handle.db.select().from(notifications).where(eq(notifications.recipientId, DEMO_USER_ID))).map(toNotification)
    expect(mine.filter((n) => n.readAt === undefined)).toHaveLength(5)
    // The like and comment alerts name exactly the people whose rows exist.
    for (const n of mine.filter((n) => n.type === 'like' || n.type === 'comment')) {
      const table = n.type === 'like' ? likes : comments
      const who = n.type === 'like' ? likes.userId : comments.authorId
      const actual = await handle.db.select({ id: who }).from(table).where(eq(table.postId, n.postId as string))
      expect([...n.actorIds].sort()).toEqual(actual.map((r) => r.id).sort())
    }
  })

  it('timestamps everything inside the 21 days before now', async () => {
    await seed(handle.db, NOW)
    const { rows } = await handle.db.$client.query<{ oldest: Date; newest: Date }>('SELECT min(created_at) AS oldest, max(created_at) AS newest FROM posts')
    expect(NOW.getTime() - rows[0].oldest.getTime()).toBeLessThan(21 * 86_400_000)
    expect(rows[0].newest.getTime()).toBeLessThan(NOW.getTime())
    const late = await handle.db.$client.query(
      `SELECT (SELECT count(*) FROM comments WHERE created_at > $1) + (SELECT count(*) FROM likes WHERE created_at > $1) + (SELECT count(*) FROM notifications WHERE updated_at > $1) AS n`,
      [NOW],
    )
    expect(Number(late.rows[0].n)).toBe(0)
  })
})

describe('seeded reactions (UX-spec §9.3)', () => {
  const reactionRows = () => handle.db.select({ postId: likes.postId, userId: likes.userId, reaction: likes.reaction }).from(likes).orderBy(likes.postId, likes.userId)

  it('stores about a quarter of the likes with a non-like reaction (3 kinds or more); a second run changes none', async () => {
    await seed(handle.db, NOW)
    const first = await reactionRows()
    const other = first.filter((l) => l.reaction !== 'like')
    expect(other.length).toBeGreaterThan(first.length * 0.15)
    expect(other.length).toBeLessThan(first.length * 0.35)
    expect(new Set(other.map((l) => l.reaction)).size).toBeGreaterThanOrEqual(3)
    await seed(handle.db, new Date(NOW.getTime() + 3_600_000))
    expect(await reactionRows()).toEqual(first)
  })

  it('keeps a reaction a person changed, and like_count stays the number of rows', async () => {
    await seed(handle.db, NOW)
    const [row] = (await reactionRows()).filter((l) => l.reaction === 'like')
    await handle.db.update(likes).set({ reaction: 'insight' }).where(sql`post_id = ${row!.postId} and user_id = ${row!.userId}`)
    await seed(handle.db, NOW)
    expect((await reactionRows()).find((l) => l.postId === row!.postId && l.userId === row!.userId)!.reaction).toBe('insight')
  })

  it('unseed leaves no seeded reaction, and a real reaction on a seed post goes with the seed person only', async () => {
    await seed(handle.db, NOW)
    const real = await makeUser(handle.db)
    const own = await makePost(handle.db, real.id)
    await handle.db.insert(likes).values({ postId: own.id, userId: real.id, reaction: 'fire' })
    await unseed(handle.db)
    expect(await reactionRows()).toEqual([{ postId: own.id, userId: real.id, reaction: 'fire' }])
  })

  it("Dana's like alerts carry the reaction of their actors, read from the rows", async () => {
    await seed(handle.db, NOW)
    const list = await createNotificationsServer(handle.db, { now: () => NOW }).list({ userId: DEMO_USER_ID, email: 'x@x.invalid', role: 'member' }, 50)
    const likeAlerts = list.filter((n) => n.type === 'like')
    expect(likeAlerts.length).toBeGreaterThanOrEqual(3)
    const rows = await reactionRows()
    for (const n of likeAlerts) {
      const mine = rows.filter((l) => l.postId === n.postId && n.actorIds.includes(l.userId)).map((l) => l.reaction)
      const same = mine.every((r) => r === mine[0])
      expect(n.reaction).toBe(same ? (mine[0] === 'like' ? undefined : mine[0]) : 'mixed')
    }
  })
})

describe('unseed', () => {
  it('removes the seed rows and whatever real rows point at them, and keeps the real person and their own post', async () => {
    await seed(handle.db, NOW)
    const real = await makeUser(handle.db)
    const own = await makePost(handle.db, real.id, { caption: 'My own post' })
    const seedPost = SEED_POSTS[0]
    // A real like and a real alert about a seed post, a real comment on it, and a real friendship with a seed person.
    await handle.db.insert(likes).values({ postId: seedPost.id, userId: real.id })
    await handle.db.insert(comments).values({ id: 'real-comment', postId: seedPost.id, authorId: real.id, body: 'hello' })
    await handle.db.insert(notifications).values({
      id: 'real-notification',
      recipientId: real.id,
      type: 'like',
      actorIds: [SEED_USERS[3].id],
      postId: seedPost.id,
      groupKey: `like:${seedPost.id}`,
    })
    await befriend(handle.db, real.id, U.maya)
    // ...and a real like on the real person's own post, which has nothing to do with the seed.
    await handle.db.insert(likes).values({ postId: own.id, userId: real.id })

    const result = await unseed(handle.db)
    expect(result.deleted).toBeGreaterThan(200)

    expect(await counts()).toEqual({
      user: 1,
      profiles: 1,
      posts: 1,
      comments: 0,
      likes: 1,
      friend_requests: 0,
      friendships: 0,
      notifications: 0,
      account: 0,
      conversations: 0,
      conversation_members: 0,
      messages: 0,
    })
    expect((await handle.db.select().from(user))[0].id).toBe(real.id)
    expect((await handle.db.select().from(posts))[0].id).toBe(own.id)
    expect((await handle.db.select().from(likes))[0]).toMatchObject({ postId: own.id, userId: real.id })
    expect(await handle.db.select().from(appMeta).where(eq(appMeta.key, 'seed_version'))).toEqual([])
  })

  it('removes the mention rows of the posts and comments it deletes (mentions.source_id has no foreign key), and keeps the others', async () => {
    await seed(handle.db, NOW)
    const real = await makeUser(handle.db)
    const own = await makePost(handle.db, real.id)
    const seedPost = SEED_POSTS[0]
    await handle.db.insert(comments).values({ id: 'real-comment', postId: seedPost.id, authorId: real.id, body: 'hello' })
    await handle.db.insert(mentions).values([
      { sourceType: 'post', sourceId: seedPost.id, userId: real.id },
      { sourceType: 'comment', sourceId: 'real-comment', userId: real.id },
      { sourceType: 'post', sourceId: own.id, userId: real.id },
    ])
    await unseed(handle.db)
    expect(await handle.db.select().from(mentions)).toEqual([{ sourceType: 'post', sourceId: own.id, userId: real.id }])
  })

  it('is a no-op on a database with no seed rows, and leaves real data alone', async () => {
    const real = await makeUser(handle.db)
    await makePost(handle.db, real.id)
    expect(await unseed(handle.db)).toEqual({ deleted: 0, media: 0, objectsLeft: 0 })
    expect(await count('user')).toBe(1)
    expect(await count('posts')).toBe(1)
  })

  it('round-trips: unseed then seed restores the same row counts', async () => {
    await seed(handle.db, NOW)
    const seeded = await counts()
    await unseed(handle.db)
    expect(await counts()).toEqual({ user: 0, profiles: 0, posts: 0, comments: 0, likes: 0, friend_requests: 0, friendships: 0, notifications: 0, account: 0, conversations: 0, conversation_members: 0, messages: 0 })
    const again = await seed(handle.db, NOW)
    expect(again.inserted).toBeGreaterThan(200)
    expect(await counts()).toEqual(seeded)
    expect((await handle.db.select().from(account)).length).toBe(0)
  })
})

describe('seed images, avatars and mentions (IM.21)', () => {
  const FILES = SEED_MEDIA_FILES.length
  const sessionOf = (userId: string) => ({ userId, email: `${userId}@x.invalid`, role: 'member' as const })
  const seedWith = async (blobs: MemoryBlobStore, at = NOW) => seed(handle.db, at, { blobs })
  const rowsOf = (table: string) => handle.db.$client.query(`SELECT * FROM ${table}`).then((r) => r.rows)

  it('with a blob store seeds the six image posts, their image rows and the three avatars', async () => {
    const blobs = new MemoryBlobStore()
    const result = await seedWith(blobs)
    expect(result.images).toBe(true)
    expect(await count('posts')).toBe(SEED_POSTS.length)
    expect(await count('media')).toBe(FILES)
    expect(await count('post_images')).toBe(8)
    const types = (await handle.db.select({ type: posts.type }).from(posts).where(sql`${posts.id} in (select post_id from post_images)`)).map((r) => r.type).sort()
    expect(types).toEqual(['image', 'image', 'link', 'link', 'prompt', 'prompt'])
    const avatars = await handle.db.select({ id: profiles.userId, media: profiles.avatarMediaId }).from(profiles).where(sql`${profiles.avatarMediaId} is not null`)
    expect(Object.fromEntries(avatars.map((a) => [a.id, a.media]))).toEqual(SEED_AVATARS)
    expect(Object.keys(SEED_AVATARS)).toHaveLength(3)
  })

  it('gives every media row is_seed, ready, thumb ready and an attach time, and writes its two objects as attached', async () => {
    const blobs = new MemoryBlobStore()
    await seedWith(blobs)
    const rows = await handle.db.select().from(media)
    expect(rows).toHaveLength(FILES)
    for (const row of rows) {
      expect(row.isSeed, row.id).toBe(true)
      expect(row.status, row.id).toBe('ready')
      expect(row.thumb, row.id).toBe('ready')
      expect(row.attachedAt, row.id).toBeInstanceOf(Date)
      expect(row.thumbCheckedAt, row.id).toBeInstanceOf(Date)
      expect(row.sha256, row.id).toMatch(/^[0-9a-f]{64}$/)
      for (const key of [mediaKey(row.id), thumbKey(row.id)]) {
        expect(blobs.stateOf(key), key).toBe('attached')
        expect(await blobs.head(key), key).not.toBeNull()
      }
      expect((await blobs.head(mediaKey(row.id)))!.bytes, row.id).toBe(row.bytes)
      expect((await blobs.head(mediaKey(row.id)))!.contentType, row.id).toBe(row.mime)
    }
    // Nothing under uploads/, and nothing but the originals and thumbnails.
    expect(blobs.keys().sort()).toEqual(rows.flatMap((r) => [mediaKey(r.id), thumbKey(r.id)]).sort())
    // The media:orphans stale rule (unattached for more than a day) never matches a seed row.
    const stale = await handle.db.$client.query(`SELECT count(*) AS n FROM media WHERE attached_at IS NULL AND created_at < now() - interval '24 hours'`)
    expect(Number(stale.rows[0].n)).toBe(0)
  })

  it('attaches each post image when its post was made, and each avatar when its person joined', async () => {
    await seedWith(new MemoryBlobStore())
    const { rows } = await handle.db.$client.query(
      `SELECT m.id, m.kind, m.attached_at, m.owner_id, p.created_at AS post_at, p.author_id
       FROM media m LEFT JOIN post_images pi ON pi.media_id = m.id LEFT JOIN posts p ON p.id = pi.post_id`,
    )
    for (const row of rows) {
      if (row.kind === 'post') {
        expect(row.attached_at.getTime(), row.id).toBe(row.post_at.getTime())
        expect(row.owner_id, row.id).toBe(row.author_id)
      } else {
        expect(row.kind).toBe('avatar')
        expect(row.attached_at.getTime(), row.id).toBeLessThan(NOW.getTime() - 20 * 86_400_000)
        expect(SEED_AVATARS[row.owner_id]).toBe(row.id)
      }
    }
  })

  it('seeding twice gives the same counts, and the second run inserts nothing', async () => {
    const blobs = new MemoryBlobStore()
    const first = await seedWith(blobs)
    expect(first.inserted).toBeGreaterThan(250)
    const before = { ...(await counts()), media: await count('media'), post_images: await count('post_images'), mentions: await count('mentions') }
    const keys = blobs.keys().sort()
    const second = await seedWith(blobs, new Date(NOW.getTime() + 3_600_000))
    expect(second).toEqual({ inserted: 0, images: true })
    expect({ ...(await counts()), media: await count('media'), post_images: await count('post_images'), mentions: await count('mentions') }).toEqual(before)
    expect(blobs.keys().sort()).toEqual(keys)
  })

  it('adds the images to a database an earlier run seeded without a store, and counts only new rows', async () => {
    await seed(handle.db, NOW)
    expect(await count('media')).toBe(0)
    const blobs = new MemoryBlobStore()
    const second = await seedWith(blobs)
    expect(second.inserted).toBeGreaterThan(0)
    expect(await count('posts')).toBe(SEED_POSTS.length)
    expect(await count('media')).toBe(FILES)
    expect((await handle.db.select().from(profiles).where(sql`${profiles.avatarMediaId} is not null`)).length).toBe(3)
    expect(blobs.keys()).toHaveLength(FILES * 2)
    expect(await seedWith(blobs)).toEqual({ inserted: 0, images: true })
  })

  it('writes the objects before it commits: a failing write leaves no row behind', async () => {
    class Failing extends MemoryBlobStore {
      override async put(key: string, body: Uint8Array, contentType: string, state: 'attached' | 'unattached'): Promise<void> {
        if (key.startsWith('thumbs/')) throw new Error('bucket unavailable')
        return super.put(key, body, contentType, state)
      }
    }
    await expect(seed(handle.db, NOW, { blobs: new Failing() })).rejects.toThrow('bucket unavailable')
    expect(await counts()).toEqual({ user: 0, profiles: 0, posts: 0, comments: 0, likes: 0, friend_requests: 0, friendships: 0, notifications: 0, account: 0, conversations: 0, conversation_members: 0, messages: 0 })
    expect(await count('media')).toBe(0)
  })

  it('with no store never inserts an image row, an image post or an avatar, and says so in the result', async () => {
    const result = await seed(handle.db, NOW)
    expect(result.images).toBe(false)
    for (const table of ['media', 'post_images']) expect(await count(table), table).toBe(0)
    expect((await handle.db.select().from(profiles).where(sql`${profiles.avatarMediaId} is not null`)).length).toBe(0)
    // Nothing points at a post that was left out: no like, comment or alert, and no mention of one.
    const stray = await handle.db.$client.query(
      `SELECT (SELECT count(*) FROM comments WHERE post_id NOT IN (SELECT id FROM posts))
            + (SELECT count(*) FROM likes WHERE post_id NOT IN (SELECT id FROM posts))
            + (SELECT count(*) FROM notifications WHERE post_id IS NOT NULL AND post_id NOT IN (SELECT id FROM posts))
            + (SELECT count(*) FROM mentions WHERE source_type = 'post' AND source_id NOT IN (SELECT id FROM posts))
            + (SELECT count(*) FROM mentions WHERE source_type = 'comment' AND source_id NOT IN (SELECT id FROM comments)) AS n`,
    )
    expect(Number(stray.rows[0].n)).toBe(0)
  })

  it('counts seed bytes toward no quota and no cap, for the owner and for the cohort', async () => {
    const blobs = new MemoryBlobStore()
    await seedWith(blobs)
    expect(Number((await handle.db.$client.query('SELECT coalesce(sum(bytes), 0) AS n FROM media')).rows[0].n)).toBeGreaterThan(50_000)
    const server = createMediaServer(handle.db, blobs, { now: () => NOW })
    for (const id of [U.maya, U.hila, U.ben]) expect((await server.usage(sessionOf(id))).usedBytes, id).toBe(0)
    expect((await server.cohort()).usedBytes).toBe(0)
  })

  it('serves a seed image and thumbnail to any signed-in person (the signed URL of the stored object)', async () => {
    const blobs = new MemoryBlobStore()
    await seedWith(blobs)
    const server = createMediaServer(handle.db, blobs, { now: () => NOW })
    const viewer = sessionOf((await makeUser(handle.db)).id)
    expect(await server.readKey(viewer, 'seed-avatar-maya')).toBe(mediaKey('seed-avatar-maya'))
    expect(await server.readKey(viewer, 'seed-photo-day', 'thumb')).toBe(thumbKey('seed-photo-day'))
    expect(await server.readKey(viewer, 'seed-gif-chart')).toBe(mediaKey('seed-gif-chart'))
  })

  it('stores a mention row for every token in a seeded caption or comment, and each is a seeded person', async () => {
    await seedWith(new MemoryBlobStore())
    const people = new Set((await handle.db.select({ id: profiles.userId }).from(profiles).where(eq(profiles.isSeed, true))).map((r) => r.id))
    const expected = new Set<string>()
    for (const p of await handle.db.select().from(posts)) for (const id of mentionIds(p.caption ?? '')) expected.add(`post|${p.id}|${id}`)
    for (const c of await handle.db.select().from(comments)) for (const id of mentionIds(c.body)) expected.add(`comment|${c.id}|${id}`)
    expect(expected.size).toBeGreaterThanOrEqual(5)
    const stored = new Set((await handle.db.select().from(mentions).where(sql`${mentions.sourceType} <> 'message'`)).map((m) => `${m.sourceType}|${m.sourceId}|${m.userId}`))
    expect(stored).toEqual(expected)
    for (const m of await handle.db.select().from(mentions)) expect(people.has(m.userId), m.userId).toBe(true) // chat mentions too
    // Dana is mentioned, and that alert is already read: her unread alerts stay 4 (the 5th is the chat mention, RC.21).
    expect([...stored].some((k) => k.endsWith(`|${DEMO_USER_ID}`))).toBe(true)
    const unread = await handle.db.select().from(notifications).where(sql`${notifications.recipientId} = ${DEMO_USER_ID} and ${notifications.readAt} is null`)
    expect(unread).toHaveLength(5)
    expect(unread.filter((n) => n.messageId === null)).toHaveLength(4)
    const alerts = await handle.db.select().from(notifications).where(sql`${notifications.type} = 'mention' and ${notifications.messageId} is null`)
    expect(alerts.length).toBeGreaterThanOrEqual(2)
    for (const a of alerts) expect(a.recipientId).toBe(DEMO_USER_ID)
  })

  it('with no store still has mention rows (a caption, a comment) and a read mention alert for Dana, all on posts that exist', async () => {
    await seed(handle.db, NOW)
    const rows = await handle.db.select().from(mentions)
    expect(rows.length).toBeGreaterThanOrEqual(2)
    expect(rows.some((m) => m.sourceType === 'post')).toBe(true)
    expect(rows.some((m) => m.sourceType === 'comment')).toBe(true)
    const alerts = await handle.db.select().from(notifications).where(sql`${notifications.type} = 'mention' and ${notifications.messageId} is null`)
    expect(alerts.length).toBeGreaterThanOrEqual(1)
    for (const a of alerts) {
      expect(a.recipientId).toBe(DEMO_USER_ID)
      expect(a.readAt).toBeInstanceOf(Date)
      expect(a.commentId).not.toBeNull()
    }
  })

  it('refuses, with what to do, a database that holds the seed people of the older ids', async () => {
    await makeUser(handle.db, { id: 'u-maya', handle: 'old-maya' })
    await handle.db.update(profiles).set({ isSeed: true }).where(eq(profiles.userId, 'u-maya'))
    await expect(seed(handle.db, NOW)).rejects.toThrow(/db:unseed.*Demo tools/)
  })

  describe('unseed', () => {
    it('deletes the rows, then the objects: no media/, thumbs/ or uploads/ key is left in the bucket', async () => {
      const blobs = new MemoryBlobStore()
      await seedWith(blobs)
      const real = await makeUser(handle.db)
      const own = await makePost(handle.db, real.id)
      const flagged = async () => {
        const tables = ['notifications', 'likes', 'comments', 'friendships', 'friend_requests', 'posts', 'media', 'profiles', 'conversations', 'conversation_members', 'messages', 'listings', 'listing_saves', 'listing_ratings', 'listing_uses']
        return (await Promise.all(tables.map(async (t) => Number((await handle.db.$client.query(`SELECT count(*) AS n FROM ${t} WHERE is_seed`)).rows[0].n)))).reduce((a, b) => a + b, 0)
      }
      const expected = await flagged() // the image rows count in `deleted`, next to the posts, comments and the seed people
      const result = await unseed(handle.db, blobs)
      expect(result).toMatchObject({ media: FILES, objectsLeft: 0 })
      expect(result.deleted).toBe(expected)
      expect(blobs.keys()).toEqual([])
      for (const prefix of ['media/', 'thumbs/', 'uploads/'] as const) expect((await blobs.list(prefix)).items, prefix).toEqual([])
      expect(await count('media')).toBe(0)
      expect(await count('post_images')).toBe(0)
      expect(await count('mentions')).toBe(0)
      expect((await handle.db.select().from(posts)).map((p) => p.id)).toEqual([own.id])
    })

    it('deletes a real person\'s objects never: it only removes what a seed row or a seed person owns', async () => {
      const blobs = new MemoryBlobStore()
      await seedWith(blobs)
      const real = await makeUser(handle.db)
      await handle.db.insert(media).values({ id: 'real-image', ownerId: real.id, kind: 'post', mime: 'image/webp', width: 10, height: 10, bytes: 5, status: 'ready', thumb: 'none', attachedAt: NOW })
      await blobs.put(mediaKey('real-image'), new Uint8Array([1, 2, 3]), 'image/webp', 'attached')
      await unseed(handle.db, blobs)
      expect(blobs.keys()).toEqual([mediaKey('real-image')])
      expect((await handle.db.select({ id: media.id }).from(media)).map((m) => m.id)).toEqual(['real-image'])
    })

    it('deletes the rows first: when the object delete fails the rows stay gone and the error names media:orphans', async () => {
      class Failing extends MemoryBlobStore {
        override async delete(): Promise<void> {
          throw new Error('SECRET-DETAIL')
        }
      }
      const blobs = new Failing()
      await seedWith(blobs)
      const error = await unseed(handle.db, blobs).catch((e: unknown) => e as Error)
      expect(error).toBeInstanceOf(Error)
      expect((error as Error).message).toContain('npm run media:orphans -- --delete')
      expect((error as Error).message).not.toContain('SECRET-DETAIL')
      expect(await count('media')).toBe(0)
      expect(await count('posts')).toBe(0)
    })

    it('with no store deletes the rows and says how many images keep their objects', async () => {
      const blobs = new MemoryBlobStore()
      await seedWith(blobs)
      const result = await unseed(handle.db)
      expect(result).toMatchObject({ media: FILES, objectsLeft: FILES })
      expect(await count('media')).toBe(0)
      expect(blobs.keys()).toHaveLength(FILES * 2)
    })

    it('round-trips with a store: unseed then seed restores the same counts and objects', async () => {
      const blobs = new MemoryBlobStore()
      await seedWith(blobs)
      const seeded = { ...(await counts()), media: await count('media'), post_images: await count('post_images'), mentions: await count('mentions') }
      const keys = blobs.keys().sort()
      await unseed(handle.db, blobs)
      expect(blobs.keys()).toEqual([])
      await seedWith(blobs)
      expect({ ...(await counts()), media: await count('media'), post_images: await count('post_images'), mentions: await count('mentions') }).toEqual(seeded)
      expect(blobs.keys().sort()).toEqual(keys)
      expect((await rowsOf('post_images')).length).toBe(8)
    })
  })
})

describe('seed chats (RC.21)', () => {
  const asDana = { userId: DEMO_USER_ID, email: 'dana@x.test', role: 'member' as const }
  const chatCounts = async () => ({
    conversations: await count('conversations'),
    members: await count('conversation_members'),
    messages: await count('messages'),
    mentions: (await handle.db.select().from(mentions).where(eq(mentions.sourceType, 'message'))).length,
  })

  it('seeds 3 direct chats and a group of 5 among seeded people and the demo student, every row is_seed', async () => {
    await seed(handle.db, NOW)
    const convs = await handle.db.select().from(conversations)
    expect(convs.filter((c) => c.kind === 'direct')).toHaveLength(3)
    const groups = convs.filter((c) => c.kind === 'group')
    expect(groups).toHaveLength(1)
    expect(groups[0].name).toBeTruthy()
    const seats = await handle.db.select().from(conversationMembers).where(eq(conversationMembers.conversationId, groups[0].id))
    expect(seats).toHaveLength(5)
    expect(seats.filter((s) => s.role === 'owner')).toHaveLength(1)
    expect(seats.some((s) => s.userId === DEMO_USER_ID)).toBe(true)
    const seedIds = new Set(SEED_USERS.map((u) => u.id))
    for (const row of await handle.db.select().from(conversationMembers)) expect(seedIds.has(row.userId)).toBe(true)
    for (const table of ['conversations', 'conversation_members', 'messages']) {
      const { rows } = await handle.db.$client.query(`SELECT count(*) FILTER (WHERE NOT is_seed) AS bad, count(*) AS total FROM ${table}`)
      expect(Number(rows[0].bad), table).toBe(0)
      expect(Number(rows[0].total), table).toBeGreaterThan(0)
    }
    // A direct chat is keyed like a real one, so a later send between the two people finds it.
    for (const c of convs.filter((c) => c.kind === 'direct')) {
      const people = (await handle.db.select().from(conversationMembers).where(eq(conversationMembers.conversationId, c.id))).map((s) => s.userId).sort()
      expect(people).toHaveLength(2)
      expect(c.directKey).toBe(`${people[0]}:${people[1]}`)
    }
  })

  it('seeding twice gives the same counts, and the second run inserts nothing', async () => {
    await seed(handle.db, NOW)
    const before = await chatCounts()
    expect(before.conversations).toBe(4)
    expect(before.messages).toBeGreaterThan(15)
    const second = await seed(handle.db, new Date(NOW.getTime() + 3_600_000))
    expect(second.inserted).toBe(0)
    expect(await chatCounts()).toEqual(before)
  })

  it('keeps every conversation consistent: last-message time, no message before its author joined, ids in time order', async () => {
    await seed(handle.db, NOW)
    for (const c of await handle.db.select().from(conversations)) {
      const list = await handle.db.select().from(messages).where(eq(messages.conversationId, c.id)).orderBy(messages.id)
      expect(list.length, c.id).toBeGreaterThan(0)
      const times = list.map((m) => m.createdAt.getTime())
      expect(times, c.id).toEqual([...times].sort((a, b) => a - b))
      expect(c.lastMessageAt?.getTime(), c.id).toBe(times.at(-1))
      expect(c.createdAt.getTime(), c.id).toBeLessThanOrEqual(times[0])
      expect(times.at(-1)).toBeLessThan(NOW.getTime())
      const seats = await handle.db.select().from(conversationMembers).where(eq(conversationMembers.conversationId, c.id))
      for (const m of list.filter((m) => m.authorId !== null)) {
        const seat = seats.find((s) => s.userId === m.authorId)
        expect(seat, `${m.id} author is a member`).toBeDefined()
        expect(m.createdAt.getTime()).toBeGreaterThanOrEqual(seat!.joinedAt.getTime())
        expect(m.clientId).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/)
      }
      // Every read pointer names a message of the conversation.
      for (const s of seats) if (s.lastReadMessageId) expect(list.map((m) => m.id)).toContain(s.lastReadMessageId)
    }
  })

  it('sorts a new real message after every seed message of its conversation (seed ids are older than any ULID made now)', async () => {
    await seed(handle.db, NOW)
    const ids = (await handle.db.select({ id: messages.id }).from(messages)).map((m) => m.id)
    const real = '01KD0000000000000000000000'
    for (const id of ids) expect(id < real).toBe(true)
  })

  it('shows Dana unread messages through the chat repo: some conversations unread, one code block, one shared post, nothing for the others', async () => {
    await seed(handle.db, NOW)
    const chat = createChatServer(handle.db, { now: () => NOW })
    const list = (await chat.list(asDana)).items
    expect(list).toHaveLength(3)
    const unread = list.filter((c) => c.unread > 0)
    // Exactly what the seed set up: Maya 2 (a text and a shared post), Yael 1, the group 3 (code, mention, Yael). Omar's is not Dana's.
    expect(Object.fromEntries(list.map((c) => [c.name ?? c.other?.handle, c.unread]))).toEqual({ 'maya-rosen': 2, 'yael-cohen': 1, 'Cohort study group': 3 })
    expect(await chat.unreadCount(asDana)).toEqual({ count: 3 })
    // The mention reaches Dana's alerts: one unread mention that opens the group's message.
    const alerts = await createNotificationsServer(handle.db, { now: () => NOW }).list(asDana, 50)
    const mention = alerts.find((n) => n.type === 'mention' && n.messageId)
    expect(mention).toMatchObject({ conversationId: list.find((c) => c.name)?.id, conversationName: 'Cohort study group' })
    expect(mention?.readAt).toBeUndefined()
    expect(alerts.filter((n) => n.readAt === undefined)).toHaveLength(5)
    const wires = (await Promise.all(list.map((c) => chat.messages(asDana, c.id)))).flatMap((p) => p.items)
    expect(wires.filter((m) => m.code)).toHaveLength(1)
    expect(wires.filter((m) => m.sharedPost)).toHaveLength(1)
    expect(wires.filter((m) => m.sharedPost)[0].sharedPost?.id).toBe('p-01')
    expect(wires.filter((m) => m.system)).toHaveLength(1)
    // Reading a conversation clears it, so the unread numbers come from the stored pointers and not from a column.
    for (const c of unread) {
      const newest = (await chat.messages(asDana, c.id)).items.at(-1)!
      await chat.markRead(asDana, c.id, newest.id)
    }
    expect((await chat.list(asDana)).items.every((c) => c.unread === 0)).toBe(true)
  })

  it('has one chat mention of Dana: a token of a group member, a mention row and an unread alert that agree', async () => {
    await seed(handle.db, NOW)
    const rows = await handle.db.select().from(mentions).where(eq(mentions.sourceType, 'message'))
    expect(rows).toHaveLength(1)
    expect(rows[0].userId).toBe(DEMO_USER_ID)
    const [message] = await handle.db.select().from(messages).where(eq(messages.id, rows[0].sourceId))
    expect(message.body).toContain(`<@${DEMO_USER_ID}>`)
    const alerts = await handle.db.select().from(notifications).where(eq(notifications.type, 'mention'))
    const chatAlerts = alerts.filter((n) => n.messageId !== null)
    expect(chatAlerts).toHaveLength(1)
    expect(chatAlerts[0]).toMatchObject({ recipientId: DEMO_USER_ID, conversationId: message.conversationId, messageId: message.id, actorIds: [message.authorId], readAt: null, isSeed: true })
  })

  it('every mention token in a message names an active member of its conversation, and has its mention row', async () => {
    await seed(handle.db, NOW)
    const stored = await handle.db.select().from(mentions).where(eq(mentions.sourceType, 'message'))
    let tokens = 0
    for (const m of await handle.db.select().from(messages)) {
      const ids = [...new Set(mentionIds(m.body ?? ''))]
      const seats = await handle.db.select().from(conversationMembers).where(eq(conversationMembers.conversationId, m.conversationId))
      for (const id of ids) {
        tokens++
        expect(seats.some((s) => s.userId === id && s.leftAt === null), `${m.id} mentions ${id}`).toBe(true)
        expect(id).not.toBe(m.authorId)
        expect(stored.some((r) => r.sourceId === m.id && r.userId === id)).toBe(true)
      }
      expect(stored.filter((r) => r.sourceId === m.id)).toHaveLength(ids.length)
    }
    expect(tokens).toBe(stored.length)
    expect(tokens).toBeGreaterThan(0)
  })

  it('writes English and Hebrew messages', async () => {
    await seed(handle.db, NOW)
    const bodies = (await handle.db.select({ body: messages.body }).from(messages)).map((m) => m.body ?? '')
    expect(bodies.some((b) => /[\u0590-\u05FF]/.test(b))).toBe(true)
    expect(bodies.some((b) => /[A-Za-z]{4}/.test(b))).toBe(true)
  })

  it('unseed leaves no chat rows, and no alert or mention about a message', async () => {
    await seed(handle.db, NOW)
    const real = await makeUser(handle.db)
    await unseed(handle.db)
    expect(await chatCounts()).toEqual({ conversations: 0, members: 0, messages: 0, mentions: 0 })
    expect(await count('message_images')).toBe(0)
    expect((await handle.db.select().from(notifications).where(sql`${notifications.conversationId} is not null`))).toEqual([])
    expect(await count('user')).toBe(1)
    expect((await handle.db.select().from(user))[0].id).toBe(real.id)
  })

  it('unseed keeps the chats of real people', async () => {
    await seed(handle.db, NOW)
    const real = await makeUser(handle.db)
    const other = await makeUser(handle.db)
    await befriend(handle.db, real.id, other.id)
    const chat = createChatServer(handle.db, { now: () => NOW })
    const sent = await chat.sendDirect({ userId: real.id, email: 'r@x.test', role: 'member' }, { userId: other.id, clientId: '01KD0000000000000000000001', body: 'hi' })
    await unseed(handle.db)
    const left = await handle.db.select().from(conversations)
    expect(left.map((c) => c.id)).toEqual([sent.conversationId])
  })

  it('skips a seed direct chat whose pair already has a real chat, says which, and seeds the rest', async () => {
    await seed(handle.db, NOW)
    // A real direct chat between two seed people (made while acting as one): the seed's own chat for the pair goes, the real one stays.
    const [pair] = await handle.db.select().from(conversations).where(sql`${conversations.directKey} = ${[U.maya, DEMO_USER_ID].sort().join(':')}`)
    await handle.db.delete(conversations).where(eq(conversations.id, pair.id))
    const realId = '01KD0000000000000000000009'
    await handle.db.insert(conversations).values({ id: realId, kind: 'direct', directKey: pair.directKey, createdBy: U.maya, createdAt: NOW, lastMessageAt: NOW })
    await handle.db.insert(conversationMembers).values([U.maya, DEMO_USER_ID].map((userId, i) => ({ id: `01KD000000000000000000010${i}`, conversationId: realId, userId, role: 'member', joinedAt: NOW })))
    const before = await chatCounts()

    const result = await seed(handle.db, new Date(NOW.getTime() + 60_000))
    expect(result.skipped).toEqual(['maya-rosen and dana-levi'])
    expect(await chatCounts()).toEqual(before)
    expect((await handle.db.select({ id: conversations.id, seed: conversations.isSeed }).from(conversations).where(eq(conversations.directKey, pair.directKey as string)))).toEqual([{ id: realId, seed: false }])
    expect(await count('conversations')).toBe(4) // 2 other seed directs, the group, the real one
    // The run that has nothing to skip says nothing about it.
    await handle.db.delete(conversations).where(eq(conversations.id, realId))
    expect((await seed(handle.db, NOW)).skipped).toBeUndefined()
    expect(await count('conversations')).toBe(4)
  })

  it('does not bring back a mention row or an alert that the server removed (a deleted message), when seeded again', async () => {
    await seed(handle.db, NOW)
    const chat = createChatServer(handle.db, { now: () => NOW })
    const [mentioned] = await handle.db.select().from(mentions).where(eq(mentions.sourceType, 'message'))
    await chat.remove({ userId: U.liam, email: 'liam@x.test', role: 'member' }, mentioned.sourceId)
    expect(await chatCounts()).toMatchObject({ mentions: 0 })
    expect((await handle.db.select().from(notifications).where(sql`${notifications.messageId} is not null`))).toEqual([])
    const again = await seed(handle.db, new Date(NOW.getTime() + 3_600_000))
    expect(again.inserted).toBe(0)
    expect(await chatCounts()).toMatchObject({ mentions: 0 })
    expect((await handle.db.select().from(notifications).where(sql`${notifications.messageId} is not null`))).toEqual([])
    const alerts = await createNotificationsServer(handle.db, { now: () => NOW }).list(asDana, 50)
    expect(alerts.filter((n) => n.type === 'mention' && n.messageId)).toEqual([])
  })

  it('round-trips: unseed then seed restores the same chat counts', async () => {
    await seed(handle.db, NOW)
    const seeded = await chatCounts()
    await unseed(handle.db)
    await seed(handle.db, NOW)
    expect(await chatCounts()).toEqual(seeded)
  })

  it('unseed also removes the image a real person sent into a seed group: its media row, and its objects', async () => {
    const blobs = new MemoryBlobStore()
    await seed(handle.db, NOW, { blobs })
    const real = await makeUser(handle.db)
    const [group] = await handle.db.select().from(conversations).where(eq(conversations.kind, 'group'))
    await handle.db.insert(conversationMembers).values({ id: '01KD0000000000000000000200', conversationId: group.id, userId: real.id, role: 'member', joinedAt: NOW })
    await handle.db.insert(media).values({ id: 'real-chat-image', ownerId: real.id, kind: 'message', mime: 'image/webp', width: 10, height: 10, bytes: 5, status: 'ready', thumb: 'ready', attachedAt: NOW })
    await handle.db.insert(messages).values({ id: '01KD0000000000000000000201', conversationId: group.id, authorId: real.id, clientId: '01KD0000000000000000000201', createdAt: NOW })
    await handle.db.insert(messageImages).values({ messageId: '01KD0000000000000000000201', mediaId: 'real-chat-image', position: 0 })
    await blobs.put(mediaKey('real-chat-image'), new Uint8Array([1]), 'image/webp', 'attached')
    await blobs.put(thumbKey('real-chat-image'), new Uint8Array([1]), 'image/webp', 'attached')

    await unseed(handle.db, blobs)
    expect(await chatCounts()).toEqual({ conversations: 0, members: 0, messages: 0, mentions: 0 })
    expect((await handle.db.select({ id: media.id }).from(media))).toEqual([])
    expect(blobs.keys()).toEqual([])
    expect(await count('user')).toBe(1)
  })

  it('seeds the same chats with and without a blob store (a chat holds no image)', async () => {
    await seed(handle.db, NOW)
    const without = await chatCounts()
    await unseed(handle.db)
    await seed(handle.db, NOW, { blobs: new MemoryBlobStore() })
    expect(await chatCounts()).toEqual(without)
    expect(await count('message_images')).toBe(0)
  })
})

const MARKET_TABLES = ['listings', 'listing_saves', 'listing_ratings', 'listing_uses'] as const
const marketCounts = async () => Object.fromEntries(await Promise.all(MARKET_TABLES.map(async (t) => [t, await count(t)])))

describe('the seed market (MK.16)', () => {
  it('lists eleven posts with saves, ratings, reviews and uses; a second run inserts nothing', async () => {
    await seed(handle.db, NOW)
    const first = await marketCounts()
    expect(first.listings).toBe(11)
    expect(first.listing_saves).toBeGreaterThan(25)
    expect(first.listing_ratings).toBeGreaterThan(15)
    expect(first.listing_uses).toBeGreaterThan(25)
    expect((await seed(handle.db, new Date(NOW.getTime() + 3_600_000)))).toEqual({ inserted: 0, images: false })
    expect(await marketCounts()).toEqual(first)
  })

  it('has the three Code posts and the template listing, all by seed people and all is_seed', async () => {
    await seed(handle.db, NOW)
    const rows = await handle.db.select({ l: listings, p: posts }).from(listings).innerJoin(posts, eq(posts.id, listings.postId))
    expect(rows.filter((r) => r.p.type === 'code')).toHaveLength(3)
    expect(rows.filter((r) => r.l.category === 'templates').map((r) => [r.l.postId, r.l.isTemplate])).toEqual([['p-46', true]])
    expect(rows.filter((r) => r.l.isTemplate)).toHaveLength(1)
    expect(rows.every((r) => r.l.isSeed && r.p.isSeed && r.l.unlistedAt === null)).toBe(true)
    expect(rows.some((r) => /[\u0590-\u05ff]/.test(r.l.title))).toBe(true)
    expect(rows.some((r) => !/[\u0590-\u05ff]/.test(r.l.title))).toBe(true)
    for (const table of ['listing_saves', 'listing_ratings', 'listing_uses']) {
      const { rows: bad } = await handle.db.$client.query(`SELECT count(*) AS n FROM ${table} WHERE NOT is_seed`)
      expect(Number(bad[0].n), table).toBe(0)
    }
  })

  it('writes every field as the server does: schema-valid input, normalised tags, title_key, search_text, a listable post', async () => {
    await seed(handle.db, NOW)
    const rows = await handle.db.select({ l: listings, p: posts }).from(listings).innerJoin(posts, eq(posts.id, listings.postId))
    for (const { l, p } of rows) {
      const input = { title: l.title, category: l.category, tags: l.tags, ...(l.notes ? { notes: l.notes } : {}) }
      expect(listingInputSchema.parse(input), l.postId).toEqual(input)
      expect(normalizeTags(l.tags).tags, l.postId).toEqual(l.tags)
      expect(l.titleKey, l.postId).toBe(searchKey(l.title))
      expect(l.searchText, l.postId).toBe(searchTextOf(input, p))
      const post = toPost(p)
      if (!isListable(post)) throw new Error(`${l.postId} is not a listable post`)
      if (l.category === 'templates') expect(l.isTemplate).toBe(true)
      const expected = l.isTemplate ? 'use_template' : { prompt: 'copy_prompt', code: 'copy_code', link: 'open_github' }[post.type]
      expect(primaryActionFor(post, l.isTemplate), l.postId).toBe(expected)
      expect(l.listedAt.getTime()).toBeGreaterThanOrEqual(p.createdAt.getTime())
      expect(l.listedAt.getTime()).toBeLessThanOrEqual(NOW.getTime())
    }
  })

  it('keeps the four counters and the bayes score equal to the rows, and nobody engages with their own listing', async () => {
    await seed(handle.db, NOW)
    const { rows } = await handle.db.$client.query<{ post_id: string; save_count: number; used_count: number; rating_count: number; rating_sum: number; saves: string; uses: string; ratings: string; stars: string }>(
      `SELECT l.post_id, l.save_count, l.used_count, l.rating_count, l.rating_sum,
              (SELECT count(*) FROM listing_saves s WHERE s.post_id = l.post_id) AS saves,
              (SELECT count(*) FROM listing_uses u WHERE u.post_id = l.post_id) AS uses,
              (SELECT count(*) FROM listing_ratings r WHERE r.post_id = l.post_id) AS ratings,
              (SELECT coalesce(sum(r.stars), 0) FROM listing_ratings r WHERE r.post_id = l.post_id) AS stars
       FROM listings l`,
    )
    expect(rows).toHaveLength(11)
    for (const r of rows) {
      expect(r.save_count, r.post_id).toBe(Number(r.saves))
      expect(r.used_count, r.post_id).toBe(Number(r.uses))
      expect(r.rating_count, r.post_id).toBe(Number(r.ratings))
      expect(r.rating_sum, r.post_id).toBe(Number(r.stars))
    }
    for (const table of ['listing_saves', 'listing_ratings', 'listing_uses']) {
      const own = await handle.db.$client.query(`SELECT count(*) AS n FROM ${table} t JOIN posts p ON p.id = t.post_id WHERE p.author_id = t.user_id`)
      expect(Number(own.rows[0].n), table).toBe(0)
    }
    expect(rows.find((r) => r.rating_count === 2), 'one listing with 2 ratings ("New")').toBeDefined()
    expect(rows.some((r) => r.rating_count >= 5)).toBe(true)
    expect(rows.some((r) => r.rating_count === 0)).toBe(true)
  })

  it('does not bring back a review, a save or an alert the server removed: a second run adds rows only for new listings', async () => {
    await seed(handle.db, NOW)
    const [rating] = await handle.db.select().from(listingRatings).where(sql`${listingRatings.review} is not null`)
    const admin = { userId: (await makeUser(handle.db)).id, email: 'a@x.invalid', role: 'admin' as const }
    await createListingEngagementServer(handle.db).removeRating(admin, rating.postId, rating.userId)
    const [save] = await handle.db.select().from(listingSaves).where(eq(listingSaves.postId, 'p-14'))
    await handle.db.delete(listingSaves).where(sql`${listingSaves.postId} = ${save.postId} and ${listingSaves.userId} = ${save.userId}`)
    await handle.db.delete(notifications).where(eq(notifications.id, 'n-dana-ms1'))
    expect(await seed(handle.db, new Date(NOW.getTime() + 3_600_000))).toEqual({ inserted: 0, images: false })
    expect(await handle.db.select().from(listingRatings).where(sql`${listingRatings.postId} = ${rating.postId} and ${listingRatings.userId} = ${rating.userId}`)).toEqual([])
    expect(await handle.db.select().from(listingSaves).where(sql`${listingSaves.postId} = ${save.postId} and ${listingSaves.userId} = ${save.userId}`)).toEqual([])
    expect(await handle.db.select().from(notifications).where(eq(notifications.id, 'n-dana-ms1'))).toEqual([])
    const { rows } = await handle.db.$client.query(
      `SELECT l.post_id FROM listings l WHERE l.rating_count <> (SELECT count(*) FROM listing_ratings r WHERE r.post_id = l.post_id)
         OR l.rating_sum <> (SELECT coalesce(sum(r.stars), 0) FROM listing_ratings r WHERE r.post_id = l.post_id)`,
    )
    expect(rows).toEqual([])
  })

  it('gives Dana read alerts about her own listing, and no unread one', async () => {
    await seed(handle.db, NOW)
    const mine = (await handle.db.select().from(notifications).where(eq(notifications.recipientId, DEMO_USER_ID))).map(toNotification)
    const market = mine.filter((n) => n.type === 'listing_saved' || n.type === 'listing_reviewed')
    expect(market.length).toBeGreaterThanOrEqual(2)
    expect(market.every((n) => n.readAt !== undefined && n.postId === 'p-14')).toBe(true)
    expect(mine.filter((n) => n.readAt === undefined)).toHaveLength(5)
  })

  it('leaves out the listings of image posts when there is no blob store (none is listed today, so all eleven stay)', async () => {
    const withImages = new Set(SEED_POSTS.filter(hasImages).map((p) => p.id))
    await seed(handle.db, NOW)
    expect((await handle.db.select({ id: listings.postId }).from(listings)).some((r) => withImages.has(r.id))).toBe(false)
  })
})

describe('unseed and the market (MK.16)', () => {
  /** What every counter of every listing says, next to what its rows say. */
  const drift = async () => {
    const { rows } = await handle.db.$client.query<{ post_id: string }>(
      `SELECT l.post_id FROM listings l WHERE
         l.save_count <> (SELECT count(*) FROM listing_saves s WHERE s.post_id = l.post_id)
         OR l.used_count <> (SELECT count(*) FROM listing_uses u WHERE u.post_id = l.post_id)
         OR l.rating_count <> (SELECT count(*) FROM listing_ratings r WHERE r.post_id = l.post_id)
         OR l.rating_sum <> (SELECT coalesce(sum(r.stars), 0) FROM listing_ratings r WHERE r.post_id = l.post_id)`,
    )
    return rows.map((r) => r.post_id)
  }

  it('removes every market row, counts them in deleted, and a second seed restores the same counts', async () => {
    await seed(handle.db, NOW)
    const seeded = await marketCounts()
    const total = (Object.values(seeded) as number[]).reduce((a, b) => a + b, 0)
    const before = await unseed(handle.db)
    expect(await marketCounts()).toEqual({ listings: 0, listing_saves: 0, listing_ratings: 0, listing_uses: 0 })
    // The market rows are named by `is_seed`, so `deleted` counts them (they are not just taken along by a cascade).
    const plain = await createTestDb()
    try {
      await seed(plain.db, NOW)
      await plain.db.delete(listingSaves)
      await plain.db.delete(listingRatings)
      await plain.db.delete(listingUses)
      await plain.db.delete(listings)
      const without = await unseed(plain.db)
      expect(before.deleted - without.deleted).toBe(total)
    } finally {
      await plain.drop()
    }
    await seed(handle.db, NOW)
    expect(await marketCounts()).toEqual(seeded)
  })

  it('recounts a real listing that a seed person saved, rated and used (and keeps the real person\'s own rows)', async () => {
    await seed(handle.db, NOW)
    const author = await makeUser(handle.db)
    const real = await makeUser(handle.db)
    const post = await makePost(handle.db, author.id, { type: 'prompt', prompt: 'A real prompt' })
    await makeListing(handle.db, post.id)
    const engage = createListingEngagementServer(handle.db, { now: () => new Date() })
    const me = (userId: string) => ({ userId, email: `${userId}@x.invalid`, role: 'member' as const })
    // A real person and two seed people (acting as them) save, rate and use the real listing.
    for (const id of [real.id, U.maya, U.omar]) {
      await engage.save(me(id), post.id)
      await engage.rate(me(id), post.id, { stars: id === real.id ? 5 : 2, review: 'a review' })
      await engage.use(me(id), post.id, 'copy')
    }
    const [mid] = await handle.db.select().from(listings).where(eq(listings.postId, post.id))
    expect([mid.saveCount, mid.usedCount, mid.ratingCount, mid.ratingSum]).toEqual([3, 3, 3, 9])

    await unseed(handle.db)

    const [after] = await handle.db.select().from(listings).where(eq(listings.postId, post.id))
    expect([after.saveCount, after.usedCount, after.ratingCount, after.ratingSum]).toEqual([1, 1, 1, 5])
    expect(await drift()).toEqual([])
    expect(await handle.db.select({ id: listingSaves.userId }).from(listingSaves)).toEqual([{ id: real.id }])
    expect(await count('posts')).toBe(1)
  })

  it('recounts a real listing touched only by flagged rows (is_seed on a real person\'s row)', async () => {
    const author = await makeUser(handle.db)
    const other = await makeUser(handle.db)
    const post = await makePost(handle.db, author.id, { type: 'prompt', prompt: 'A real prompt' })
    await makeListing(handle.db, post.id, { saveCount: 1, ratingCount: 1, ratingSum: 4, usedCount: 1 })
    await handle.db.insert(listingSaves).values({ postId: post.id, userId: other.id, isSeed: true })
    await handle.db.insert(listingRatings).values({ postId: post.id, userId: other.id, stars: 4, isSeed: true })
    await handle.db.insert(listingUses).values({ postId: post.id, userId: other.id, via: 'copy', isSeed: true })
    const result = await unseed(handle.db)
    expect(result.deleted).toBe(3)
    const [row] = await handle.db.select().from(listings).where(eq(listings.postId, post.id))
    expect([row.saveCount, row.usedCount, row.ratingCount, row.ratingSum]).toEqual([0, 0, 0, 0])
  })

  it('leaves the counters of a real listing nobody seed touched alone', async () => {
    const author = await makeUser(handle.db)
    const real = await makeUser(handle.db)
    const post = await makePost(handle.db, author.id, { type: 'prompt', prompt: 'A real prompt' })
    await makeListing(handle.db, post.id)
    const engage = createListingEngagementServer(handle.db, { now: () => new Date() })
    await engage.save({ userId: real.id, email: 'r@x.invalid', role: 'member' }, post.id)
    await seed(handle.db, NOW)
    await unseed(handle.db)
    const [row] = await handle.db.select().from(listings).where(eq(listings.postId, post.id))
    expect(row.saveCount).toBe(1)
    expect(await drift()).toEqual([])
  })
})
