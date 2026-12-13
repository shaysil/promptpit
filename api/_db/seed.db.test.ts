import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { newPostInputSchema } from '../../shared/domain/schemas.ts'
import { mediaKey, thumbKey } from '../../shared/rules/media.ts'
import { mentionIds } from '../../shared/rules/mentions.ts'
import { createMediaServer } from '../_data/repos/media.ts'
import { MemoryBlobStore } from '../_test/memory-blob-store.ts'
import { createTestDb, resetTestDb } from '../_test/db.ts'
import { befriend, makePost, makeUser } from '../_test/factories.ts'
import { toNotification, toPost } from './mappers.ts'
import { account, appMeta, comments, friendRequests, friendships, likes, media, mentions, notifications, posts, profiles, user } from './schema.ts'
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
const TABLES = ['user', 'profiles', 'posts', 'comments', 'likes', 'friend_requests', 'friendships', 'notifications', 'account'] as const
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
    expect(SEED_VERSION).toBe(3)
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
    for (const table of ['profiles', 'posts', 'comments', 'likes', 'friend_requests', 'friendships', 'notifications']) {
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

  it('gives Dana 5 friends, 2 incoming and 1 outgoing request, and 4 unread alerts', async () => {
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
    expect(mine.filter((n) => n.readAt === undefined)).toHaveLength(4)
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
    expect(await counts()).toEqual({ user: 0, profiles: 0, posts: 0, comments: 0, likes: 0, friend_requests: 0, friendships: 0, notifications: 0, account: 0 })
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
    expect(await counts()).toEqual({ user: 0, profiles: 0, posts: 0, comments: 0, likes: 0, friend_requests: 0, friendships: 0, notifications: 0, account: 0 })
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
    const stored = new Set((await handle.db.select().from(mentions)).map((m) => `${m.sourceType}|${m.sourceId}|${m.userId}`))
    expect(stored).toEqual(expected)
    for (const m of await handle.db.select().from(mentions)) expect(people.has(m.userId), m.userId).toBe(true)
    // Dana is mentioned, and that alert is already read: her unread count stays 4.
    expect([...stored].some((k) => k.endsWith(`|${DEMO_USER_ID}`))).toBe(true)
    const unread = await handle.db.select().from(notifications).where(sql`${notifications.recipientId} = ${DEMO_USER_ID} and ${notifications.readAt} is null`)
    expect(unread).toHaveLength(4)
    const alerts = await handle.db.select().from(notifications).where(eq(notifications.type, 'mention'))
    expect(alerts.length).toBeGreaterThanOrEqual(2)
    for (const a of alerts) expect(a.recipientId).toBe(DEMO_USER_ID)
  })

  it('with no store still has mention rows (a caption, a comment) and a read mention alert for Dana, all on posts that exist', async () => {
    await seed(handle.db, NOW)
    const rows = await handle.db.select().from(mentions)
    expect(rows.length).toBeGreaterThanOrEqual(2)
    expect(rows.some((m) => m.sourceType === 'post')).toBe(true)
    expect(rows.some((m) => m.sourceType === 'comment')).toBe(true)
    const alerts = await handle.db.select().from(notifications).where(eq(notifications.type, 'mention'))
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
        const tables = ['notifications', 'likes', 'comments', 'friendships', 'friend_requests', 'posts', 'media', 'profiles']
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
