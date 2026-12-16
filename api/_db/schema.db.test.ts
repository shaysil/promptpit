// Constraints and cascades of the M2.5 schema, against a real database. (That schema.ts matches the applied SQL
// column by column is checked for every table in migrate.db.test.ts.)
import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestDb, resetTestDb } from '../_test/db.ts'
import { befriend, makeCodePost, makeListing, makePost, makeUser } from '../_test/factories.ts'
import { bayesScore } from '../../shared/rules/market.ts'
import {
  alertPrefs,
  comments,
  conversationMembers,
  conversations,
  friendRequests,
  friendships,
  likes,
  listingRatings,
  listings,
  listingSaves,
  listingUses,
  marketActions,
  media,
  mediaUploads,
  mentions,
  messageImages,
  messages,
  notifications,
  postImages,
  posts,
  profiles,
  user,
} from './schema.ts'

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

/** The Postgres error code behind a rejected query (Drizzle wraps the driver error in `cause`). */
async function pgCode(promise: PromiseLike<unknown>): Promise<string | undefined> {
  try {
    await promise
  } catch (error) {
    const e = error as { code?: string; cause?: { code?: string } }
    return e.cause?.code ?? e.code
  }
  return undefined
}
const CHECK = '23514'
const UNIQUE = '23505'
const FK = '23503'

const count = async (table: string) => Number((await handle.db.$client.query(`SELECT count(*) AS n FROM ${table}`)).rows[0].n)

describe('Better Auth tables (researched against Better Auth 1.7.30, 2026-12-07)', () => {
  const columnsOf = async (table: string) =>
    (
      await handle.db.$client.query<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 ORDER BY column_name`,
        [table],
      )
    ).rows.map((r) => r.column_name)

  it.each([
    ['user', ['ban_expires', 'ban_reason', 'banned', 'created_at', 'email', 'email_verified', 'id', 'image', 'name', 'role', 'updated_at']],
    ['session', ['created_at', 'expires_at', 'id', 'impersonated_by', 'ip_address', 'token', 'updated_at', 'user_agent', 'user_id']],
    [
      'account',
      ['access_token', 'access_token_expires_at', 'account_id', 'created_at', 'id', 'id_token', 'password', 'provider_id', 'refresh_token', 'refresh_token_expires_at', 'scope', 'updated_at', 'user_id'],
    ],
    ['verification', ['created_at', 'expires_at', 'id', 'identifier', 'updated_at', 'value']],
    ['rate_limit', ['count', 'id', 'key', 'last_request']],
  ])('%s has the columns Better Auth expects', async (table, expected) => {
    expect(await columnsOf(table)).toEqual(expected)
  })

  it('stores timestamps as timestamptz and the rate-limit clock as bigint', async () => {
    const { rows } = await handle.db.$client.query<{ table_name: string; column_name: string; data_type: string }>(
      `SELECT table_name, column_name, data_type FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name IN ('user', 'session', 'rate_limit')
         AND column_name IN ('created_at', 'expires_at', 'last_request')`,
    )
    expect(rows.filter((r) => r.column_name !== 'last_request').every((r) => r.data_type === 'timestamp with time zone')).toBe(true)
    expect(rows.find((r) => r.column_name === 'last_request')?.data_type).toBe('bigint')
  })
})

describe('updated_at', () => {
  it('moves on its own for a Better Auth table (user), which Better Auth relies on', async () => {
    const a = await makeUser(handle.db)
    const [before] = await handle.db.select().from(user).where(eq(user.id, a.id))
    await new Promise((resolve) => setTimeout(resolve, 5))
    await handle.db.update(user).set({ name: 'Renamed' }).where(eq(user.id, a.id))
    const [after] = await handle.db.select().from(user).where(eq(user.id, a.id))
    expect(after.updatedAt.getTime()).toBeGreaterThan(before.updatedAt.getTime())
  })
})

describe('friendships', () => {
  it('fails when user_a > user_b, or when they are equal', async () => {
    const a = await makeUser(handle.db, { id: 'u-a' })
    const b = await makeUser(handle.db, { id: 'u-b' })
    expect(await pgCode(handle.db.insert(friendships).values({ userA: b.id, userB: a.id }))).toBe(CHECK)
    expect(await pgCode(handle.db.insert(friendships).values({ userA: a.id, userB: a.id }))).toBe(CHECK)
    expect(await pgCode(handle.db.insert(friendships).values({ userA: a.id, userB: b.id }))).toBeUndefined()
  })

  it('compares ids bytewise, like pairOf, whatever the database collation', async () => {
    const upper = await makeUser(handle.db, { id: 'B-user' })
    const lower = await makeUser(handle.db, { id: 'a-user' })
    // 'B' (0x42) sorts before 'a' (0x61) bytewise, though a locale-aware collation puts 'a' first.
    expect(await pgCode(handle.db.insert(friendships).values({ userA: lower.id, userB: upper.id }))).toBe(CHECK)
    expect(await pgCode(handle.db.insert(friendships).values({ userA: upper.id, userB: lower.id }))).toBeUndefined()
  })

  it('cascades when either person is deleted', async () => {
    const a = await makeUser(handle.db)
    const b = await makeUser(handle.db)
    await befriend(handle.db, a.id, b.id)
    expect(await count('friendships')).toBe(1)
    await handle.db.delete(user).where(sql`${user.id} = ${b.id}`)
    expect(await count('friendships')).toBe(0)
  })
})

describe('friend_requests', () => {
  const request = (id: string, fromId: string, toId: string, status = 'pending') => ({ id, fromId, toId, status })

  it('fails a second pending request with the same (from_id, to_id)', async () => {
    const a = await makeUser(handle.db)
    const b = await makeUser(handle.db)
    await handle.db.insert(friendRequests).values(request('r1', a.id, b.id))
    expect(await pgCode(handle.db.insert(friendRequests).values(request('r2', a.id, b.id)))).toBe(UNIQUE)
  })

  it('allows a new pending request once the earlier one is answered, and the reverse direction', async () => {
    const a = await makeUser(handle.db)
    const b = await makeUser(handle.db)
    await handle.db.insert(friendRequests).values(request('r1', a.id, b.id, 'declined'))
    await handle.db.insert(friendRequests).values(request('r2', a.id, b.id, 'cancelled'))
    await handle.db.insert(friendRequests).values(request('r3', a.id, b.id))
    await handle.db.insert(friendRequests).values(request('r4', b.id, a.id))
    expect(await count('friend_requests')).toBe(4)
  })

  it('rejects an unknown status', async () => {
    const a = await makeUser(handle.db)
    const b = await makeUser(handle.db)
    expect(await pgCode(handle.db.insert(friendRequests).values(request('r1', a.id, b.id, 'maybe')))).toBe(CHECK)
  })
})

describe('notifications', () => {
  const notification = (id: string, recipientId: string, over: Partial<typeof notifications.$inferInsert> = {}) => ({
    id,
    recipientId,
    type: 'like',
    actorIds: [],
    ...over,
  })

  it('fails two unread notifications with the same (recipient_id, group_key)', async () => {
    const a = await makeUser(handle.db)
    await handle.db.insert(notifications).values(notification('n1', a.id, { groupKey: 'like:p1' }))
    expect(await pgCode(handle.db.insert(notifications).values(notification('n2', a.id, { groupKey: 'like:p1' })))).toBe(UNIQUE)
  })

  it('allows the same group_key once the first is read, for another recipient, or with no group_key', async () => {
    const a = await makeUser(handle.db)
    const b = await makeUser(handle.db)
    await handle.db.insert(notifications).values(notification('n1', a.id, { groupKey: 'like:p1', readAt: new Date() }))
    await handle.db.insert(notifications).values(notification('n2', a.id, { groupKey: 'like:p1' }))
    await handle.db.insert(notifications).values(notification('n3', b.id, { groupKey: 'like:p1' }))
    await handle.db.insert(notifications).values(notification('n4', a.id, { type: 'friend_request' }))
    await handle.db.insert(notifications).values(notification('n5', a.id, { type: 'friend_request' }))
    expect(await count('notifications')).toBe(5)
  })

  it('keeps updated_at (the latest-activity time) when an alert is marked read', async () => {
    const a = await makeUser(handle.db)
    const at = new Date('2026-12-01T10:00:00.000Z')
    await handle.db.insert(notifications).values(notification('n1', a.id, { createdAt: at, updatedAt: at }))
    await handle.db.update(notifications).set({ readAt: new Date() }).where(eq(notifications.id, 'n1'))
    const [row] = await handle.db.select().from(notifications)
    expect(row.readAt).not.toBeNull()
    expect(row.updatedAt).toEqual(at)
  })

  it('stores actor ids as an array and rejects an unknown type', async () => {
    const a = await makeUser(handle.db)
    await handle.db.insert(notifications).values(notification('n1', a.id, { actorIds: ['x', 'y'] }))
    const [row] = await handle.db.select().from(notifications)
    expect(row.actorIds).toEqual(['x', 'y'])
    expect(await pgCode(handle.db.insert(notifications).values(notification('n2', a.id, { type: 'poke' })))).toBe(CHECK)
  })

  it('is deleted with the post or the request it points at', async () => {
    const a = await makeUser(handle.db)
    const b = await makeUser(handle.db)
    const post = await makePost(handle.db, a.id)
    await handle.db.insert(friendRequests).values({ id: 'r1', fromId: b.id, toId: a.id })
    await handle.db.insert(notifications).values([
      notification('n1', a.id, { postId: post.id, groupKey: `like:${post.id}` }),
      notification('n2', a.id, { type: 'friend_request', requestId: 'r1' }),
    ])
    await handle.db.delete(friendRequests).where(sql`${friendRequests.id} = 'r1'`)
    expect(await count('notifications')).toBe(1)
    await handle.db.delete(posts).where(sql`${posts.id} = ${post.id}`)
    expect(await count('notifications')).toBe(0)
  })
})

describe('posts, comments and likes', () => {
  it('rejects negative counters and an unknown type', async () => {
    const a = await makeUser(handle.db)
    const base = { authorId: a.id, type: 'text', body: {} }
    expect(await pgCode(handle.db.insert(posts).values({ ...base, id: 'p1', likeCount: -1 }))).toBe(CHECK)
    expect(await pgCode(handle.db.insert(posts).values({ ...base, id: 'p2', commentCount: -1 }))).toBe(CHECK)
    expect(await pgCode(handle.db.insert(posts).values({ ...base, id: 'p3', type: 'poke' }))).toBe(CHECK)
    expect(await pgCode(handle.db.insert(posts).values({ ...base, id: 'p4' }))).toBeUndefined()
  })

  it('keeps one like per (post, person) and cascades from the post and the person', async () => {
    const a = await makeUser(handle.db)
    const b = await makeUser(handle.db)
    const post = await makePost(handle.db, a.id)
    await handle.db.insert(likes).values({ postId: post.id, userId: b.id })
    expect(await pgCode(handle.db.insert(likes).values({ postId: post.id, userId: b.id }))).toBe(UNIQUE)
    expect(await pgCode(handle.db.insert(likes).values({ postId: 'nope', userId: b.id }))).toBe(FK)
    await handle.db.insert(comments).values({ id: 'c1', postId: post.id, authorId: b.id, body: 'hi' })
    await handle.db.delete(user).where(sql`${user.id} = ${b.id}`) // the liker and commenter
    expect(await count('likes')).toBe(0)
    expect(await count('comments')).toBe(0)
    expect(await count('posts')).toBe(1)
    await handle.db.delete(user).where(sql`${user.id} = ${a.id}`) // the author
    expect(await count('posts')).toBe(0)
  })

  it('reads an existing like row as like and refuses a reaction outside the list (UX-spec §9.2)', async () => {
    const a = await makeUser(handle.db)
    const b = await makeUser(handle.db)
    const post = await makePost(handle.db, a.id)
    await handle.db.execute(sql`insert into likes (post_id, user_id) values (${post.id}, ${b.id})`) // the old code's insert names no reaction
    expect((await handle.db.select().from(likes))[0]!.reaction).toBe('like')
    const c = await makeUser(handle.db)
    expect(await pgCode(handle.db.insert(likes).values({ postId: post.id, userId: c.id, reaction: 'love' }))).toBe(CHECK)
    expect(await pgCode(handle.db.insert(likes).values({ postId: post.id, userId: c.id, reaction: 'fire' }))).toBeUndefined()
    expect(await pgCode(handle.db.update(likes).set({ reaction: '' }).where(sql`${likes.userId} = ${c.id}`))).toBe(CHECK)
    const res = await handle.db.execute(sql`select conname from pg_constraint where conname = 'likes_reaction_valid'`)
    expect(res.rows).toHaveLength(1)
  })

  it('indexes comments by author and time (the per-person rate limit counts them)', async () => {
    const res = await handle.db.execute(sql`select indexdef from pg_indexes where indexname = 'comments_author_created_at_idx'`)
    expect(res.rows).toEqual([{ indexdef: expect.stringMatching(/ON public\.comments USING btree \(author_id, created_at\)$/) }])
  })

  it('stores jsonb bodies', async () => {
    const a = await makeUser(handle.db)
    const post = await makePost(handle.db, a.id, { type: 'prompt', prompt: 'Do the thing', model: 'M' })
    const [row] = await handle.db.select().from(posts)
    expect(row.body).toEqual({ prompt: 'Do the thing', model: 'M' })
    expect(row.hasRepo).toBe(false)
    expect(post).toMatchObject({ type: 'prompt', prompt: 'Do the thing', model: 'M' })
  })
})

describe('profiles', () => {
  it('keeps handles unique and lowercase', async () => {
    const a = await makeUser(handle.db, { handle: 'maya' })
    const b = await makeUser(handle.db, { handle: 'omar' })
    expect(a.handle).toBe('maya')
    expect(await pgCode(handle.db.update(profiles).set({ handle: 'maya' }).where(sql`${profiles.userId} = ${b.id}`))).toBe(UNIQUE)
    expect(await pgCode(handle.db.update(profiles).set({ handle: 'Omar' }).where(sql`${profiles.userId} = ${b.id}`))).toBe(CHECK)
  })

  it('is deleted with its user, and rejects a locale other than en or he', async () => {
    const a = await makeUser(handle.db)
    expect(await pgCode(handle.db.update(profiles).set({ locale: 'fr' }).where(sql`${profiles.userId} = ${a.id}`))).toBe(CHECK)
    await handle.db.delete(user).where(sql`${user.id} = ${a.id}`)
    expect(await count('profiles')).toBe(0)
  })
})

describe('media, post_images, mentions (IM.8)', () => {
  const mediaRow = (id: string, ownerId: string, over: Partial<typeof media.$inferInsert> = {}) => ({
    id,
    ownerId,
    kind: 'post',
    mime: 'image/webp',
    width: 800,
    height: 600,
    bytes: 1000,
    ...over,
  })

  it('accepts an image post type and a mention alert type, and defaults the new columns', async () => {
    const a = await makeUser(handle.db)
    await handle.db.insert(posts).values({ id: 'p1', authorId: a.id, type: 'image', body: {} })
    await handle.db.insert(media).values(mediaRow('m1', a.id))
    const [m] = await handle.db.select().from(media)
    expect(m).toMatchObject({ status: 'pending', thumb: 'unknown', sha256: null, attachedAt: null, thumbCheckedAt: null, isSeed: false })
    await handle.db.insert(notifications).values({ id: 'n1', recipientId: a.id, type: 'mention', actorIds: [] })
    await handle.db.insert(alertPrefs).values({ userId: a.id })
    const [prefs] = await handle.db.select().from(alertPrefs)
    expect(prefs.mention).toBe(true)
  })

  it('refuses a media row with an unknown kind, mime, status or thumb state, or a size below 1', async () => {
    const a = await makeUser(handle.db)
    const bad = (over: Partial<typeof media.$inferInsert>, id: string) => pgCode(handle.db.insert(media).values(mediaRow(id, a.id, over)))
    expect(await bad({ kind: 'banner' }, 'k')).toBe(CHECK)
    expect(await bad({ mime: 'image/png' }, 'mi')).toBe(CHECK)
    expect(await bad({ status: 'done' }, 's')).toBe(CHECK)
    expect(await bad({ thumb: 'maybe' }, 't')).toBe(CHECK)
    expect(await bad({ width: 0 }, 'w')).toBe(CHECK)
    expect(await bad({ height: 0 }, 'h')).toBe(CHECK)
    expect(await bad({ bytes: 0 }, 'b')).toBe(CHECK)
    expect(await bad({}, 'ok')).toBeUndefined()
  })

  it('deletes a person\'s media with the person, and indexes it by (owner_id, attached_at)', async () => {
    const a = await makeUser(handle.db)
    await handle.db.insert(media).values(mediaRow('m1', a.id))
    const res = await handle.db.execute(sql`select indexdef from pg_indexes where indexname = 'media_owner_attached_idx'`)
    expect(res.rows).toEqual([{ indexdef: expect.stringMatching(/ON public\.media USING btree \(owner_id, attached_at\)$/) }])
    await handle.db.delete(user).where(eq(user.id, a.id))
    expect(await count('media')).toBe(0)
  })

  describe('post_images', () => {
    const attach = (postId: string, mediaId: string, position: number, alt?: string) =>
      handle.db.insert(postImages).values({ postId, mediaId, position, alt })

    it('cascades from the post, and leaves the media row (the repo deletes it and its objects)', async () => {
      const a = await makeUser(handle.db)
      const post = await makePost(handle.db, a.id)
      await handle.db.insert(media).values([mediaRow('m1', a.id), mediaRow('m2', a.id)])
      await attach(post.id, 'm1', 0, 'A chart')
      await attach(post.id, 'm2', 1)
      expect(await count('post_images')).toBe(2)
      await handle.db.delete(posts).where(eq(posts.id, post.id))
      expect(await count('post_images')).toBe(0)
      expect(await count('media')).toBe(2)
    })

    it('cascades from the media row, whatever the order of other cascades', async () => {
      const a = await makeUser(handle.db)
      const post = await makePost(handle.db, a.id)
      await handle.db.insert(media).values([mediaRow('m1', a.id), mediaRow('m2', a.id)])
      await attach(post.id, 'm1', 0)
      await attach(post.id, 'm2', 1)
      await handle.db.delete(media).where(eq(media.id, 'm1'))
      const rows = await handle.db.select().from(postImages)
      expect(rows.map((r) => r.mediaId)).toEqual(['m2'])
      expect(await count('posts')).toBe(1)
    })

    it('accepts positions 0 to 3 and refuses 4 and -1', async () => {
      const a = await makeUser(handle.db)
      const post = await makePost(handle.db, a.id)
      await handle.db.insert(media).values([0, 1, 2, 3, 4, 5].map((i) => mediaRow(`m${i}`, a.id)))
      for (const i of [0, 1, 2, 3]) expect(await pgCode(attach(post.id, `m${i}`, i))).toBeUndefined()
      expect(await pgCode(attach(post.id, 'm4', 4))).toBe(CHECK)
      expect(await pgCode(attach(post.id, 'm5', -1))).toBe(CHECK)
    })

    it('refuses a repeated position on one post and one media on two posts', async () => {
      const a = await makeUser(handle.db)
      const p1 = await makePost(handle.db, a.id)
      const p2 = await makePost(handle.db, a.id)
      await handle.db.insert(media).values([mediaRow('m1', a.id), mediaRow('m2', a.id)])
      await attach(p1.id, 'm1', 0)
      expect(await pgCode(attach(p1.id, 'm2', 0))).toBe(UNIQUE)
      expect(await pgCode(attach(p2.id, 'm1', 0))).toBe(UNIQUE)
      expect(await pgCode(attach(p1.id, 'nope', 1))).toBe(FK)
    })

    it('refuses a description over 500 characters (code points) and keeps one of exactly 500', async () => {
      const a = await makeUser(handle.db)
      const post = await makePost(handle.db, a.id)
      await handle.db.insert(media).values([mediaRow('m1', a.id), mediaRow('m2', a.id)])
      expect(await pgCode(attach(post.id, 'm1', 0, '😀'.repeat(501)))).toBe(CHECK)
      expect(await pgCode(attach(post.id, 'm2', 1, '😀'.repeat(500)))).toBeUndefined()
    })

    it('goes away with the author in one delete (posts, post_images and media together)', async () => {
      const a = await makeUser(handle.db)
      const post = await makePost(handle.db, a.id)
      await handle.db.insert(media).values(mediaRow('m1', a.id))
      await attach(post.id, 'm1', 0)
      await handle.db.delete(user).where(eq(user.id, a.id))
      expect(await count('post_images')).toBe(0)
      expect(await count('media')).toBe(0)
    })
  })

  describe('mentions', () => {
    it('keeps one row per (source_type, source_id, user_id), refuses another source type, and goes with the person', async () => {
      const a = await makeUser(handle.db)
      const b = await makeUser(handle.db)
      const row = { sourceType: 'post', sourceId: 'p1', userId: b.id }
      await handle.db.insert(mentions).values(row)
      expect(await pgCode(handle.db.insert(mentions).values(row))).toBe(UNIQUE)
      expect(await pgCode(handle.db.insert(mentions).values({ ...row, sourceType: 'comment' }))).toBeUndefined()
      expect(await pgCode(handle.db.insert(mentions).values({ ...row, sourceType: 'bio' }))).toBe(CHECK)
      expect(await pgCode(handle.db.insert(mentions).values({ ...row, userId: 'nope' }))).toBe(FK)
      await handle.db.insert(mentions).values({ ...row, userId: a.id })
      await handle.db.delete(user).where(eq(user.id, b.id))
      expect(await count('mentions')).toBe(1)
    })
  })

  describe('profiles.avatar_media_id', () => {
    it('is set to null when the media row is deleted, and refuses an unknown media id', async () => {
      const a = await makeUser(handle.db)
      await handle.db.insert(media).values(mediaRow('m1', a.id, { kind: 'avatar', width: 256, height: 256 }))
      await handle.db.update(profiles).set({ avatarMediaId: 'm1' }).where(eq(profiles.userId, a.id))
      expect(await pgCode(handle.db.update(profiles).set({ avatarMediaId: 'nope' }).where(eq(profiles.userId, a.id)))).toBe(FK)
      await handle.db.delete(media).where(eq(media.id, 'm1'))
      const [p] = await handle.db.select().from(profiles).where(eq(profiles.userId, a.id))
      expect(p.avatarMediaId).toBeNull()
      expect(await count('profiles')).toBe(1)
    })
  })

  describe('media_uploads', () => {
    it('logs an upload per person and keeps the row when the media row is deleted', async () => {
      const a = await makeUser(handle.db)
      await handle.db.insert(media).values(mediaRow('m1', a.id))
      await handle.db.insert(mediaUploads).values({ id: 'm1', userId: a.id })
      await handle.db.delete(media).where(eq(media.id, 'm1'))
      const [log] = await handle.db.select().from(mediaUploads)
      expect(log).toMatchObject({ id: 'm1', userId: a.id })
      expect(log.createdAt).toBeInstanceOf(Date)
      const res = await handle.db.execute(sql`select indexdef from pg_indexes where indexname = 'media_uploads_created_at_idx'`)
      expect(res.rows).toHaveLength(1)
    })
  })

  describe('notifications.comment_id', () => {
    it('is deleted with the comment it points at', async () => {
      const a = await makeUser(handle.db)
      const b = await makeUser(handle.db)
      const post = await makePost(handle.db, a.id)
      await handle.db.insert(comments).values({ id: 'c1', postId: post.id, authorId: b.id, body: 'hi @a' })
      await handle.db.insert(notifications).values({ id: 'n1', recipientId: a.id, type: 'mention', actorIds: [b.id], postId: post.id, commentId: 'c1' })
      await handle.db.delete(comments).where(eq(comments.id, 'c1'))
      expect(await count('notifications')).toBe(0)
    })
  })
})

describe('chat tables (RC.4)', () => {
  const mediaRow = (id: string, ownerId: string, over: Partial<typeof media.$inferInsert> = {}) => ({
    id,
    ownerId,
    kind: 'message',
    mime: 'image/webp',
    width: 800,
    height: 600,
    bytes: 1000,
    ...over,
  })
  const group = (id: string, over: Partial<typeof conversations.$inferInsert> = {}) => ({ id, kind: 'group', name: 'Project X', ...over })
  const direct = (id: string, a: string, b: string, over: Partial<typeof conversations.$inferInsert> = {}) => ({
    id,
    kind: 'direct',
    directKey: a < b ? `${a}:${b}` : `${b}:${a}`,
    ...over,
  })
  const member = (id: string, conversationId: string, userId: string, over: Partial<typeof conversationMembers.$inferInsert> = {}) => ({
    id,
    conversationId,
    userId,
    role: 'member',
    joinedAt: new Date('2026-12-01T10:00:00.000Z'),
    ...over,
  })
  const message = (id: string, conversationId: string, authorId: string | null, over: Partial<typeof messages.$inferInsert> = {}) => ({
    id,
    conversationId,
    authorId,
    clientId: `c-${id}`,
    body: 'hi',
    createdAt: new Date('2026-12-01T10:00:00.000Z'),
    ...over,
  })

  it('defaults the new columns on profiles, members and messages', async () => {
    const a = await makeUser(handle.db)
    const [p] = await handle.db.select().from(profiles).where(eq(profiles.userId, a.id))
    expect(p.showOnline).toBe(true)
    await handle.db.insert(conversations).values(group('g1'))
    await handle.db.insert(conversationMembers).values(member('m1', 'g1', a.id))
    await handle.db.insert(messages).values(message('x1', 'g1', a.id))
    const [m] = await handle.db.select().from(conversationMembers)
    expect(m).toMatchObject({ muted: false, leftAt: null, lastReadMessageId: null, isSeed: false })
    const [msg] = await handle.db.select().from(messages)
    expect(msg).toMatchObject({ editedAt: null, deletedAt: null, system: null, sharedPostId: null, isSeed: false })
    const [c] = await handle.db.select().from(conversations)
    expect(c).toMatchObject({ lastMessageAt: null, createdBy: null, isSeed: false })
  })

  it('has no SQL default for joined_at or a message created_at: a missing JS timestamp fails (visibleIn compares milliseconds, now() has microseconds)', async () => {
    const a = await makeUser(handle.db)
    await handle.db.insert(conversations).values(group('g1'))
    const NOT_NULL = '23502'
    expect(
      await pgCode(handle.db.execute(sql`insert into conversation_members (id, conversation_id, user_id, role) values ('m1', 'g1', ${a.id}, 'member')`)),
    ).toBe(NOT_NULL)
    expect(
      await pgCode(handle.db.execute(sql`insert into messages (id, conversation_id, author_id, client_id, body) values ('x1', 'g1', ${a.id}, 'k1', 'hi')`)),
    ).toBe(NOT_NULL)
    expect(await count('conversation_members')).toBe(0)
    expect(await count('messages')).toBe(0)
  })

  describe('conversations', () => {
    it('refuses an unknown kind, a direct without a key or with a name, and a group with a key, no name or a long name', async () => {
      const a = await makeUser(handle.db)
      const b = await makeUser(handle.db)
      const insert = (row: typeof conversations.$inferInsert) => pgCode(handle.db.insert(conversations).values(row))
      expect(await insert({ id: 'c1', kind: 'channel', name: 'x' })).toBe(CHECK)
      expect(await insert({ id: 'c2', kind: 'direct' })).toBe(CHECK)
      expect(await insert(direct('c3', a.id, b.id, { name: 'no' }))).toBe(CHECK)
      expect(await insert(group('c4', { directKey: 'a:b' }))).toBe(CHECK)
      expect(await insert(group('c5', { name: null }))).toBe(CHECK)
      expect(await insert(group('c6', { name: '' }))).toBe(CHECK)
      expect(await insert(group('c7', { name: 'x'.repeat(61) }))).toBe(CHECK)
      expect(await insert(group('c8', { name: 'x'.repeat(60) }))).toBeUndefined()
      expect(await insert(direct('c9', a.id, b.id))).toBeUndefined()
    })

    it('keeps one direct conversation per pair (direct_key is unique)', async () => {
      const a = await makeUser(handle.db)
      const b = await makeUser(handle.db)
      await handle.db.insert(conversations).values(direct('c1', a.id, b.id))
      expect(await pgCode(handle.db.insert(conversations).values(direct('c2', b.id, a.id)))).toBe(UNIQUE)
    })

    it('keeps the conversation when its creator is deleted', async () => {
      const a = await makeUser(handle.db)
      await handle.db.insert(conversations).values(group('g1', { createdBy: a.id }))
      await handle.db.delete(user).where(eq(user.id, a.id))
      const [c] = await handle.db.select().from(conversations)
      expect(c.createdBy).toBeNull()
    })
  })

  describe('conversation_members', () => {
    it('refuses a second ACTIVE row for the same person and conversation, but allows earlier periods', async () => {
      const a = await makeUser(handle.db)
      await handle.db.insert(conversations).values(group('g1'))
      const t0 = new Date('2026-12-01T10:00:00.000Z')
      const t1 = new Date('2026-12-02T10:00:00.000Z')
      await handle.db.insert(conversationMembers).values(member('m1', 'g1', a.id, { joinedAt: t0, leftAt: t1 }))
      await handle.db.insert(conversationMembers).values(member('m2', 'g1', a.id, { joinedAt: t1 }))
      expect(await pgCode(handle.db.insert(conversationMembers).values(member('m3', 'g1', a.id)))).toBe(UNIQUE)
      // A period ended and a second active one may exist at once; two ended periods are fine too.
      await handle.db.update(conversationMembers).set({ leftAt: new Date('2026-12-03T10:00:00.000Z') }).where(eq(conversationMembers.id, 'm2'))
      expect(await pgCode(handle.db.insert(conversationMembers).values(member('m3', 'g1', a.id)))).toBeUndefined()
      expect(await count('conversation_members')).toBe(3)
    })

    it('refuses an unknown role and a period that ends before it starts', async () => {
      const a = await makeUser(handle.db)
      await handle.db.insert(conversations).values(group('g1'))
      const at = new Date('2026-12-01T10:00:00.000Z')
      expect(await pgCode(handle.db.insert(conversationMembers).values(member('m1', 'g1', a.id, { role: 'admin' })))).toBe(CHECK)
      expect(
        await pgCode(handle.db.insert(conversationMembers).values(member('m2', 'g1', a.id, { joinedAt: at, leftAt: new Date(at.getTime() - 1) }))),
      ).toBe(CHECK)
      expect(await pgCode(handle.db.insert(conversationMembers).values(member('m3', 'g1', a.id, { joinedAt: at, leftAt: at })))).toBeUndefined()
    })

    it('indexes (user_id, left_at) and cascades from the conversation and from the person', async () => {
      const a = await makeUser(handle.db)
      const b = await makeUser(handle.db)
      const res = await handle.db.execute(sql`select indexdef from pg_indexes where indexname = 'conversation_members_user_left_idx'`)
      expect(res.rows).toEqual([{ indexdef: expect.stringMatching(/ON public\.conversation_members USING btree \(user_id, left_at\)$/) }])
      await handle.db.insert(conversations).values([group('g1'), group('g2')])
      await handle.db.insert(conversationMembers).values([
        member('m1', 'g1', a.id),
        member('m2', 'g1', b.id),
        member('m3', 'g2', a.id),
        member('m4', 'g2', b.id),
      ])
      await handle.db.delete(user).where(eq(user.id, b.id))
      expect(await count('conversation_members')).toBe(2)
      await handle.db.delete(conversations).where(eq(conversations.id, 'g1'))
      expect(await count('conversation_members')).toBe(1)
    })
  })

  describe('messages', () => {
    it('fails a duplicate (author_id, client_id) and allows the same client id for another author', async () => {
      const a = await makeUser(handle.db)
      const b = await makeUser(handle.db)
      await handle.db.insert(conversations).values(group('g1'))
      await handle.db.insert(messages).values(message('x1', 'g1', a.id, { clientId: 'c1' }))
      expect(await pgCode(handle.db.insert(messages).values(message('x2', 'g1', a.id, { clientId: 'c1' })))).toBe(UNIQUE)
      expect(await pgCode(handle.db.insert(messages).values(message('x3', 'g1', b.id, { clientId: 'c1' })))).toBeUndefined()
    })

    it('keeps the message, with no author, when the author is deleted', async () => {
      const a = await makeUser(handle.db)
      await handle.db.insert(conversations).values(group('g1'))
      await handle.db.insert(messages).values(message('x1', 'g1', a.id))
      await handle.db.delete(user).where(eq(user.id, a.id))
      const [m] = await handle.db.select().from(messages)
      expect(m.authorId).toBeNull()
    })

    it('checks the code block: at most 20,000 characters, a label of at most 30, a label only with code', async () => {
      const a = await makeUser(handle.db)
      await handle.db.insert(conversations).values(group('g1'))
      const insert = (id: string, over: Partial<typeof messages.$inferInsert>) =>
        pgCode(handle.db.insert(messages).values(message(id, 'g1', a.id, { body: null, ...over })))
      expect(await insert('x1', { codeText: 'x'.repeat(20_001) })).toBe(CHECK)
      expect(await insert('x2', { codeText: 'x'.repeat(20_000) })).toBeUndefined()
      expect(await insert('x3', { codeText: 'x', codeLabel: 'y'.repeat(31) })).toBe(CHECK)
      expect(await insert('x4', { codeText: 'x', codeLabel: 'y'.repeat(30) })).toBeUndefined()
      expect(await insert('x5', { codeLabel: 'Prompt' })).toBe(CHECK)
    })

    it('keeps a system line free of text, code and a shared post', async () => {
      const a = await makeUser(handle.db)
      await handle.db.insert(conversations).values(group('g1'))
      const system = { kind: 'created', actorId: a.id } as const
      const insert = (id: string, over: Partial<typeof messages.$inferInsert>) =>
        pgCode(handle.db.insert(messages).values(message(id, 'g1', null, { body: null, clientId: id, system, ...over })))
      expect(await insert('s1', {})).toBeUndefined()
      expect(await insert('s2', { body: 'text' })).toBe(CHECK)
      expect(await insert('s3', { codeText: 'x' })).toBe(CHECK)
      expect(await insert('s4', { sharedPostId: 'p1' })).toBe(CHECK)
      const [row] = await handle.db.select().from(messages).where(eq(messages.id, 's1'))
      expect(row.system).toEqual(system)
    })

    it('has the (conversation_id, id desc) index and goes with its conversation', async () => {
      const a = await makeUser(handle.db)
      const res = await handle.db.execute(sql`select indexdef from pg_indexes where indexname = 'messages_conversation_id_idx'`)
      expect(res.rows).toEqual([{ indexdef: expect.stringMatching(/ON public\.messages USING btree \(conversation_id, id DESC( NULLS FIRST)?\)$/) }])
      await handle.db.insert(conversations).values(group('g1'))
      await handle.db.insert(messages).values([message('x1', 'g1', a.id), message('x2', 'g1', a.id)])
      await handle.db.delete(conversations).where(eq(conversations.id, 'g1'))
      expect(await count('messages')).toBe(0)
    })
  })

  describe('message_images', () => {
    const attach = (messageId: string, mediaId: string, position: number) =>
      handle.db.insert(messageImages).values({ messageId, mediaId, position })

    it('refuses position 4, repeats of a position, and one image in two messages', async () => {
      const a = await makeUser(handle.db)
      await handle.db.insert(conversations).values(group('g1'))
      await handle.db.insert(messages).values([message('x1', 'g1', a.id), message('x2', 'g1', a.id)])
      await handle.db.insert(media).values(['m0', 'm1', 'm2', 'm3', 'm4'].map((id) => mediaRow(id, a.id)))
      for (const [i, id] of ['m0', 'm1', 'm2', 'm3'].entries()) expect(await pgCode(attach('x1', id, i))).toBeUndefined()
      expect(await pgCode(attach('x1', 'm4', 4))).toBe(CHECK)
      expect(await pgCode(attach('x1', 'm4', 0))).toBe(UNIQUE)
      expect(await pgCode(attach('x2', 'm0', 0))).toBe(UNIQUE)
      expect(await pgCode(attach('x2', 'nope', 0))).toBe(FK)
    })

    it('goes with the message, and with the media row; the media row survives the message', async () => {
      const a = await makeUser(handle.db)
      await handle.db.insert(conversations).values(group('g1'))
      await handle.db.insert(messages).values(message('x1', 'g1', a.id))
      await handle.db.insert(media).values([mediaRow('m1', a.id), mediaRow('m2', a.id)])
      await attach('x1', 'm1', 0)
      await attach('x1', 'm2', 1)
      await handle.db.delete(media).where(eq(media.id, 'm2'))
      expect(await count('message_images')).toBe(1)
      await handle.db.delete(conversations).where(eq(conversations.id, 'g1'))
      expect(await count('message_images')).toBe(0)
      expect(await count('media')).toBe(1)
    })
  })

  describe('existing tables', () => {
    it("accepts media of kind 'message' and mentions from a message", async () => {
      const a = await makeUser(handle.db)
      const b = await makeUser(handle.db)
      expect(await pgCode(handle.db.insert(media).values(mediaRow('m1', a.id)))).toBeUndefined()
      expect(await pgCode(handle.db.insert(media).values(mediaRow('m2', a.id, { kind: 'banner' })))).toBe(CHECK)
      expect(await pgCode(handle.db.insert(mentions).values({ sourceType: 'message', sourceId: 'x1', userId: b.id }))).toBeUndefined()
    })

    it('deletes a mention alert with its message and with its conversation', async () => {
      const a = await makeUser(handle.db)
      const b = await makeUser(handle.db)
      await handle.db.insert(conversations).values([group('g1'), group('g2')])
      await handle.db.insert(messages).values([message('x1', 'g1', b.id), message('x2', 'g2', b.id)])
      const alert = (id: string, conversationId: string, messageId: string) => ({
        id,
        recipientId: a.id,
        type: 'mention',
        actorIds: [b.id],
        conversationId,
        messageId,
      })
      await handle.db.insert(notifications).values([alert('n1', 'g1', 'x1'), alert('n2', 'g2', 'x2')])
      expect(await pgCode(handle.db.insert(notifications).values(alert('n3', 'nope', 'x1')))).toBe(FK)
      expect(await pgCode(handle.db.insert(notifications).values(alert('n4', 'g1', 'nope')))).toBe(FK)
      await handle.db.delete(messages).where(eq(messages.id, 'x1'))
      expect(await count('notifications')).toBe(1)
      await handle.db.delete(conversations).where(eq(conversations.id, 'g2'))
      expect(await count('notifications')).toBe(0)
    })
  })
})

describe('code market (MK.4)', () => {
  it('accepts a code post and still refuses an unknown type', async () => {
    const a = await makeUser(handle.db)
    const post = await makeCodePost(handle.db, a.id)
    expect(post.type).toBe('code')
    expect(await pgCode(handle.db.insert(posts).values({ id: 'x', authorId: a.id, type: 'snippet', body: {} as never }))).toBe(CHECK)
  })

  it('creates pg_trgm, so a trigram search works', async () => {
    const { rows } = await handle.db.$client.query<{ s: number }>(`SELECT similarity('react hooks', 'react hook') AS s`)
    expect(Number(rows[0]!.s)).toBeGreaterThan(0.5)
  })

  it('keeps the listing 1:1 with its post and checks category and counters', async () => {
    const a = await makeUser(handle.db)
    const post = await makeCodePost(handle.db, a.id)
    const row = await makeListing(handle.db, post.id)
    expect(row).toMatchObject({ saveCount: 0, usedCount: 0, ratingCount: 0, ratingSum: 0, isTemplate: false, tags: [], unlistedAt: null, isSeed: false })
    expect(await pgCode(makeListing(handle.db, post.id))).toBe(UNIQUE)
    const other = await makeCodePost(handle.db, a.id)
    expect(await pgCode(makeListing(handle.db, other.id, { category: 'bogus' as never }))).toBe(CHECK)
    expect(await pgCode(makeListing(handle.db, other.id, { saveCount: -1 }))).toBe(CHECK)
    expect(await pgCode(makeListing(handle.db, other.id, { ratingSum: -1 }))).toBe(CHECK)
    expect(await pgCode(makeListing(handle.db, 'no-such-post'))).toBe(FK)
  })

  it('computes bayes_score in the database exactly as bayesScore does', async () => {
    const a = await makeUser(handle.db)
    for (const [ratingCount, ratingSum] of [
      [0, 0],
      [1, 5],
      [20, 90],
      [3, 6],
      [7, 13],
    ] as const) {
      const post = await makeCodePost(handle.db, a.id)
      await makeListing(handle.db, post.id, { ratingCount, ratingSum })
      const { rows } = await handle.db.$client.query<{ bayes_score: string }>(`SELECT bayes_score FROM listings WHERE post_id = $1`, [post.id])
      expect(Number(rows[0]!.bayes_score)).toBeCloseTo(bayesScore(ratingCount, ratingSum), 10)
    }
    const post = await makeCodePost(handle.db, a.id)
    await makeListing(handle.db, post.id, { ratingCount: 1, ratingSum: 5 })
    await handle.db.update(listings).set({ ratingCount: 2, ratingSum: 9 }).where(eq(listings.postId, post.id))
    const { rows } = await handle.db.$client.query<{ bayes_score: string }>(`SELECT bayes_score FROM listings WHERE post_id = $1`, [post.id])
    expect(Number(rows[0]!.bayes_score)).toBeCloseTo(bayesScore(2, 9), 10) // it follows the counters
  })

  it('fails a duplicate save, use or rating of the same pair, and a rating of 0 or 6', async () => {
    const a = await makeUser(handle.db)
    const b = await makeUser(handle.db)
    const post = await makeCodePost(handle.db, a.id)
    await makeListing(handle.db, post.id)
    await handle.db.insert(listingSaves).values({ postId: post.id, userId: b.id })
    expect(await pgCode(handle.db.insert(listingSaves).values({ postId: post.id, userId: b.id }))).toBe(UNIQUE)
    await handle.db.insert(listingUses).values({ postId: post.id, userId: b.id, via: 'copy' })
    expect(await pgCode(handle.db.insert(listingUses).values({ postId: post.id, userId: b.id, via: 'github' }))).toBe(UNIQUE)
    expect(await pgCode(handle.db.insert(listingUses).values({ postId: post.id, userId: a.id, via: 'email' }))).toBe(CHECK)
    await handle.db.insert(listingRatings).values({ postId: post.id, userId: b.id, stars: 5 })
    expect(await pgCode(handle.db.insert(listingRatings).values({ postId: post.id, userId: b.id, stars: 4 }))).toBe(UNIQUE)
    expect(await pgCode(handle.db.insert(listingRatings).values({ postId: post.id, userId: a.id, stars: 6 }))).toBe(CHECK)
    expect(await pgCode(handle.db.insert(listingRatings).values({ postId: post.id, userId: a.id, stars: 0 }))).toBe(CHECK)
    expect(await pgCode(handle.db.insert(listingSaves).values({ postId: 'no-such-post', userId: a.id }))).toBe(FK)
  })

  it('checks the market_actions kind', async () => {
    const a = await makeUser(handle.db)
    await handle.db.insert(marketActions).values({ id: 'm1', userId: a.id, kind: 'listing' })
    await handle.db.insert(marketActions).values({ id: 'm2', userId: a.id, kind: 'rating' })
    expect(await pgCode(handle.db.insert(marketActions).values({ id: 'm3', userId: a.id, kind: 'use' }))).toBe(CHECK)
  })

  it('accepts the two market alert types and cascades them, and the four tables, with the post', async () => {
    const a = await makeUser(handle.db)
    const b = await makeUser(handle.db)
    const post = await makeCodePost(handle.db, a.id)
    await makeListing(handle.db, post.id)
    await handle.db.insert(listingSaves).values({ postId: post.id, userId: b.id })
    await handle.db.insert(listingUses).values({ postId: post.id, userId: b.id, via: 'copy' })
    await handle.db.insert(listingRatings).values({ postId: post.id, userId: b.id, stars: 3, review: 'ok' })
    await handle.db.insert(notifications).values([
      { id: 'n1', recipientId: a.id, type: 'listing_saved', actorIds: [b.id], postId: post.id, groupKey: `listing_saved:${post.id}` },
      { id: 'n2', recipientId: a.id, type: 'listing_reviewed', actorIds: [b.id], postId: post.id },
    ])
    expect(await pgCode(handle.db.insert(notifications).values({ id: 'n3', recipientId: a.id, type: 'listing_poked', actorIds: [] }))).toBe(CHECK)
    for (const t of ['listings', 'listing_saves', 'listing_uses', 'listing_ratings', 'notifications']) expect(await count(t)).toBeGreaterThan(0)
    await handle.db.delete(posts).where(eq(posts.id, post.id))
    for (const t of ['listings', 'listing_saves', 'listing_uses', 'listing_ratings', 'notifications']) expect(await count(t)).toBe(0)
  })

  it('removes a person’s saves, uses, ratings and action log with them, and leaves the listing', async () => {
    const a = await makeUser(handle.db)
    const b = await makeUser(handle.db)
    const post = await makeCodePost(handle.db, a.id)
    await makeListing(handle.db, post.id)
    await handle.db.insert(listingSaves).values({ postId: post.id, userId: b.id })
    await handle.db.insert(listingUses).values({ postId: post.id, userId: b.id, via: 'template' })
    await handle.db.insert(listingRatings).values({ postId: post.id, userId: b.id, stars: 2 })
    await handle.db.insert(marketActions).values({ id: 'm1', userId: b.id, kind: 'rating' })
    await handle.db.delete(user).where(eq(user.id, b.id))
    for (const t of ['listing_saves', 'listing_uses', 'listing_ratings', 'market_actions']) expect(await count(t)).toBe(0)
    expect(await count('listings')).toBe(1)
  })

  it('defaults both market alert preferences to on', async () => {
    const a = await makeUser(handle.db)
    await handle.db.insert(alertPrefs).values({ userId: a.id })
    const [row] = await handle.db.select().from(alertPrefs)
    expect(row).toMatchObject({ listingSaved: true, listingReviewed: true })
  })
})
