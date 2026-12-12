import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { newPostInputSchema } from '../../shared/domain/schemas.ts'
import { createTestDb, resetTestDb } from '../_test/db.ts'
import { befriend, makePost, makeUser } from '../_test/factories.ts'
import { toNotification, toPost } from './mappers.ts'
import { account, appMeta, comments, friendRequests, friendships, likes, mentions, notifications, posts, profiles, user } from './schema.ts'
import { DEMO_USER_ID, SEED_POSTS, SEED_VERSION, SEED_USERS, seed, unseed } from './seed/index.ts'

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
const counts = async () => Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t, await count(t)])))

describe('seed', () => {
  it('fills an empty database with 16 users and every seed post; a second run inserts nothing', async () => {
    const first = await seed(handle.db, NOW)
    expect(first.inserted).toBeGreaterThan(200)
    expect(await count('user')).toBe(16)
    expect(await count('profiles')).toBe(16)
    expect(await count('posts')).toBe(SEED_POSTS.length)
    const before = await counts()

    const second = await seed(handle.db, new Date(NOW.getTime() + 3_600_000))
    expect(second).toEqual({ inserted: 0 })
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
    expect(SEED_VERSION).toBe(2)
  })

  it('coexists with real people: a second run leaves them alone', async () => {
    await seed(handle.db, NOW)
    await makeUser(handle.db)
    expect(await seed(handle.db, NOW)).toEqual({ inserted: 0 })
    expect(await count('user')).toBe(17)
  })

  it('stores posts that map through toPost and pass newPostInputSchema, with no image post', async () => {
    await seed(handle.db, NOW)
    const rows = await handle.db.select().from(posts)
    expect(rows).toHaveLength(SEED_POSTS.length)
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
    expect(rows).toHaveLength(SEED_POSTS.length)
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
    await befriend(handle.db, real.id, 'u-maya')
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
    expect(await unseed(handle.db)).toEqual({ deleted: 0 })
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
