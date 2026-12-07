// Seed and unseed (SPEC §8.4, PLAN M2.5). `seed` is deterministic and idempotent: fixed ids and ON CONFLICT (primary key)
// DO NOTHING, so a second run inserts nothing. Every other clash (a real person holding a seed handle or email) is an error
// that rolls the whole transaction back, never a silently skipped row. Everything it writes is `is_seed`; `unseed` removes exactly that and whatever
// cascades from it, never real people's own rows.
import { sql } from 'drizzle-orm'
import { charCount } from '../../../shared/domain/limits.ts'
import type { Db } from '../client.ts'
import { postRow } from '../mappers.ts'
import { appMeta, comments, friendRequests, friendships, likes, notifications, posts, profiles, user } from '../schema.ts'
import { SEED_POSTS } from './posts.ts'
import { buildSocial, type SocialRows } from './social.ts'
import { seedEmail, SEED_USERS } from './users.ts'
import { SEED_VERSION, SEED_VERSION_KEY } from './version.ts'

export { SEED_POSTS } from './posts.ts'
export { SEED_REPOS, type SeedRepo } from './repos.ts'
export { DEMO_USER_ID, SEED_USERS } from './users.ts'
export { applyWelcomePackage, WELCOME_PACKAGE } from './welcome.ts'
export { SEED_COMMENTS, SEED_LIKES } from './social.ts'
export { unseed } from '../unseed.ts'
export { SEED_VERSION, SEED_VERSION_KEY } from './version.ts'

const HOUR = 3_600_000
const USER_AGE_HOURS = 24 * 21

type Insert<T extends { $inferInsert: unknown }> = T['$inferInsert']

export interface SeedRows extends SocialRows {
  users: Insert<typeof user>[]
  profiles: Insert<typeof profiles>[]
  posts: Insert<typeof posts>[]
}

/** Every row of the seed world for `now`, without touching a database. Counters on posts match the rows. */
export function buildSeedRows(now: Date): SeedRows {
  const joined = new Date(now.getTime() - USER_AGE_HOURS * HOUR)
  const postTimes = new Map(SEED_POSTS.map((p) => [p.id, new Date(now.getTime() - p.ago * HOUR)]))
  const social = buildSocial(postTimes, now)

  const likeCount = new Map<string, number>()
  for (const like of social.likes) likeCount.set(like.postId, (likeCount.get(like.postId) ?? 0) + 1)
  const commentCount = new Map<string, number>()
  for (const comment of social.comments) commentCount.set(comment.postId, (commentCount.get(comment.postId) ?? 0) + 1)

  return {
    users: SEED_USERS.map((p) => ({
      id: p.id,
      name: p.name,
      email: seedEmail(p.handle),
      emailVerified: false,
      createdAt: joined,
      updatedAt: joined,
    })),
    profiles: SEED_USERS.map((p) => ({
      userId: p.id,
      handle: p.handle,
      bio: p.bio,
      locale: p.locale,
      onboardedAt: joined,
      isSeed: true,
    })),
    posts: SEED_POSTS.map((p) => ({
      ...postRow(p.authorId, p.input, postTimes.get(p.id) as Date, p.id),
      likeCount: likeCount.get(p.id) ?? 0,
      commentCount: commentCount.get(p.id) ?? 0,
      isSeed: true,
    })),
    ...social,
  }
}

/** Rows per INSERT: well below the 65,535-parameter limit even for the widest table. */
const CHUNK = 500

async function chunks<T>(rows: T[], insert: (chunk: T[]) => Promise<number>): Promise<number> {
  let inserted = 0
  for (let i = 0; i < rows.length; i += CHUNK) inserted += await insert(rows.slice(i, i + CHUNK))
  return inserted
}

/**
 * Inserts the seed world (one transaction) and records `seed_version`. Returns how many rows were new: 0 on a database
 * that already holds it.
 */
export async function seed(db: Db, now: Date): Promise<{ inserted: number }> {
  const rows = buildSeedRows(now)
  return db.transaction(async (tx) => {
    let inserted = 0
    // Parents before children.
    inserted += await chunks(rows.users, async (v) => (await tx.insert(user).values(v).onConflictDoNothing({ target: user.id }).returning({ id: user.id })).length)
    inserted += await chunks(rows.profiles, async (v) => (await tx.insert(profiles).values(v).onConflictDoNothing({ target: profiles.userId }).returning({ id: profiles.userId })).length)
    inserted += await chunks(rows.posts, async (v) => (await tx.insert(posts).values(v).onConflictDoNothing({ target: posts.id }).returning({ id: posts.id })).length)
    inserted += await chunks(rows.comments, async (v) => (await tx.insert(comments).values(v).onConflictDoNothing({ target: comments.id }).returning({ id: comments.id })).length)
    inserted += await chunks(rows.likes, async (v) => (await tx.insert(likes).values(v).onConflictDoNothing({ target: [likes.postId, likes.userId] }).returning({ id: likes.postId })).length)
    inserted += await chunks(rows.friendRequests, async (v) => (await tx.insert(friendRequests).values(v).onConflictDoNothing({ target: friendRequests.id }).returning({ id: friendRequests.id })).length)
    inserted += await chunks(rows.friendships, async (v) => (await tx.insert(friendships).values(v).onConflictDoNothing({ target: [friendships.userA, friendships.userB] }).returning({ id: friendships.userA })).length)
    inserted += await chunks(rows.notifications, async (v) => (await tx.insert(notifications).values(v).onConflictDoNothing({ target: notifications.id }).returning({ id: notifications.id })).length)
    await tx
      .insert(appMeta)
      .values({ key: SEED_VERSION_KEY, value: String(SEED_VERSION) })
      .onConflictDoUpdate({ target: appMeta.key, set: { value: sql`excluded.value` } })
    return { inserted }
  })
}

/** Longest prompt and URL among the seed posts, for tests and the layout review. */
export function longestSeedContent(): { promptChars: number; urlChars: number } {
  let promptChars = 0
  let urlChars = 0
  for (const { input } of SEED_POSTS) {
    if (input.type === 'prompt') promptChars = Math.max(promptChars, charCount(input.prompt))
    if (input.type === 'link') urlChars = Math.max(urlChars, charCount(input.url))
  }
  return { promptChars, urlChars }
}
