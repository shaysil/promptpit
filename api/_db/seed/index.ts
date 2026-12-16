// Seed and unseed (SPEC §8.4, PLAN M2.5). `seed` is deterministic and idempotent: fixed ids and ON CONFLICT (primary key)
// DO NOTHING, so a second run inserts nothing. Every other clash (a real person holding a seed handle or email) is an error
// that rolls the whole transaction back, never a silently skipped row. Everything it writes is `is_seed`; `unseed` removes exactly that and whatever
// cascades from it, never real people's own rows.
import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { charCount } from '../../../shared/domain/limits.ts'
import { mentionIds } from '../../../shared/rules/mentions.ts'
import type { BlobStore } from '../../_lib/blob-store.ts'
import type { Db, Tx } from '../client.ts'
import { postRow } from '../mappers.ts'
import { appMeta, comments, conversationMembers, conversations, friendRequests, friendships, likes, listingRatings, listings, listingSaves, listingUses, media, mentions, messages, notifications, postImages, posts, profiles, user } from '../schema.ts'
import { buildChat, seedChatPair } from './chat.ts'
import { buildMarket, type MarketRows } from './market.ts'
import { buildMediaRows, hasImages, SEED_AVATARS, seedObjects, type SeedMediaRows } from './media.ts'
import { SEED_POSTS } from './posts.ts'
import { buildSocial, type SocialRows } from './social.ts'
import { seedEmail, SEED_USERS } from './users.ts'
import { SEED_VERSION, SEED_VERSION_KEY } from './version.ts'

export { SEED_POSTS } from './posts.ts'
export { SEED_REPOS, SEED_TEMPLATE_REPO, type SeedRepo } from './repos.ts'
export { SEED_LISTINGS, SEED_RATINGS, SEED_SAVES, SEED_USES } from './market.ts'
export { DEMO_USER_ID, SEED_USERS, U } from './users.ts'
export { hasImages, SEED_AVATARS, SEED_IMAGE, SEED_MEDIA_FILES } from './media.ts'
export { applyWelcomePackage, WELCOME_PACKAGE } from './welcome.ts'
export { SEED_COMMENTS, SEED_LIKES } from './social.ts'
export { CHAT_SHARED_POST, SEED_CHATS } from './chat.ts'
export { unseed } from '../unseed.ts'
export { IMAGE_POST_IDS } from './posts.ts'
export { SEED_VERSION, SEED_VERSION_KEY } from './version.ts'

const HOUR = 3_600_000
const USER_AGE_HOURS = 24 * 21

type Insert<T extends { $inferInsert: unknown }> = T['$inferInsert']

export interface SeedRows extends Omit<SocialRows, 'notifications'>, MarketRows, SeedMediaRows {
  users: Insert<typeof user>[]
  profiles: Insert<typeof profiles>[]
  posts: Insert<typeof posts>[]
  /** Who the captions, comments and chat messages mention (`<@id>` tokens), as `mentions` rows. */
  mentions: Insert<typeof mentions>[]
  /** The seeded chats (RC.21): three direct conversations and a group, with their seats and messages. */
  conversations: Insert<typeof conversations>[]
  conversationMembers: Insert<typeof conversationMembers>[]
  messages: Insert<typeof messages>[]
}

/**
 * Every row of the seed world for `now`, without touching a database. Counters on posts match the rows. With
 * `withMedia: false` (no blob store to hold the files) the posts with images, their likes and comments, the image rows and
 * the three avatars are left out, so no row ever points at an object that is not there.
 */
export function buildSeedRows(now: Date, withMedia = true): SeedRows {
  const joined = new Date(now.getTime() - USER_AGE_HOURS * HOUR)
  const seedPosts = withMedia ? SEED_POSTS : SEED_POSTS.filter((p) => !hasImages(p))
  const postTimes = new Map(seedPosts.map((p) => [p.id, new Date(now.getTime() - p.ago * HOUR)]))
  const social = buildSocial(postTimes, now)
  const images = withMedia ? buildMediaRows(seedPosts, postTimes, joined) : { media: [], postImages: [] }

  const market = buildMarket(seedPosts, postTimes, now)
  const chat = buildChat(now)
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
      ...(withMedia && SEED_AVATARS[p.id] ? { avatarMediaId: SEED_AVATARS[p.id] } : {}),
      isSeed: true,
    })),
    posts: seedPosts.map((p) => ({
      ...postRow(p.authorId, p.input, postTimes.get(p.id) as Date, p.id),
      likeCount: likeCount.get(p.id) ?? 0,
      commentCount: commentCount.get(p.id) ?? 0,
      isSeed: true,
    })),
    ...images,
    mentions: [...mentionRows(seedPosts, social.comments), ...chat.messageMentions],
    conversations: chat.conversations,
    conversationMembers: chat.conversationMembers,
    messages: chat.messages,
    ...social,
    ...market,
    // Dana's alerts about posts and requests, those about her listing, then the chat mention alerts (after the messages they name).
    notifications: [...social.notifications, ...market.notifications, ...chat.mentionAlerts],
  }
}

/** One row per person each caption and comment mentions (a person twice in one text is one row, as the server stores it). */
function mentionRows(seedPosts: typeof SEED_POSTS, seedComments: SocialRows['comments']): Insert<typeof mentions>[] {
  const rows: Insert<typeof mentions>[] = []
  const add = (sourceType: 'post' | 'comment', sourceId: string, text: string | null | undefined) => {
    for (const userId of new Set(mentionIds(text ?? ''))) rows.push({ sourceType, sourceId, userId })
  }
  for (const p of seedPosts) add('post', p.id, p.input.caption)
  for (const c of seedComments) add('comment', c.id as string, c.body)
  return rows
}

/** The alerts about a listing (saved, reviewed): written with the listing, like its saves and ratings. */
const isListingAlert = (n: { type: string }) => n.type === 'listing_saved' || n.type === 'listing_reviewed'

/** Rows per INSERT: well below the 65,535-parameter limit even for the widest table. */
const CHUNK = 500

async function chunks<T>(rows: T[], insert: (chunk: T[]) => Promise<number>): Promise<number> {
  let inserted = 0
  for (let i = 0; i < rows.length; i += CHUNK) inserted += await insert(rows.slice(i, i + CHUNK))
  return inserted
}

export interface SeedOptions {
  /**
   * Where the seed images go. With a store the seed writes the objects (`media/<id>`, `thumbs/<id>.webp`, tagged `attached`)
   * before it commits, so a row never exists without its object. Without one, the seed leaves out the six image posts (and
   * their likes, comments and alerts) and the three avatars: it never inserts a `ready` row for an object that is missing.
   */
  blobs?: BlobStore
}

/**
 * Inserts the seed world (one transaction) and records `seed_version`. Returns how many rows were new: 0 on a database
 * that already holds it. `images` tells whether the image posts and avatars are part of this run.
 *
 * With a blob store the objects are written (again, on a second run: the bytes are the same) inside the transaction
 * after the rows, so a failed write rolls the rows back. A commit that fails after the writes leaves objects with no
 * row; `npm run media:orphans` lists and removes them. A seed person whose profile was inserted by an earlier run
 * without images gets the avatar now.
 */
export async function seed(db: Db, now: Date, options: SeedOptions = {}): Promise<{ inserted: number; images: boolean; skipped?: string[] }> {
  const { blobs } = options
  const rows = buildSeedRows(now, blobs !== undefined)
  return db.transaction(async (tx) => {
    // Seed version 2 used ids like `u-maya`. Those people would clash with the new ones on their handles: say what to do.
    const known = new Set(rows.users.map((u) => u.id))
    const old = (await tx.select({ id: profiles.userId }).from(profiles).where(eq(profiles.isSeed, true))).filter((r) => !known.has(r.id))
    if (old.length > 0) throw new Error('This database holds seed people from an older seed version. Run npm run db:unseed, then npm run db:seed (locally, Settings, Demo tools, Reset does both and gives local accounts their welcome friends again).')
    // A real direct chat between two seed people (made while acting as them) already holds that pair's key. The seed's own
    // chat for the pair is left out, with its seats, messages, mentions and alerts, and the run says which pair it skipped.
    const skippedChats = await skipTakenDirects(tx, rows)
    let inserted = 0
    // Parents before children.
    inserted += await chunks(rows.users, async (v) => (await tx.insert(user).values(v).onConflictDoNothing({ target: user.id }).returning({ id: user.id })).length)
    inserted += await chunks(rows.media, async (v) => (await tx.insert(media).values(v).onConflictDoNothing({ target: media.id }).returning({ id: media.id })).length)
    inserted += await chunks(rows.profiles, async (v) => (await tx.insert(profiles).values(v).onConflictDoNothing({ target: profiles.userId }).returning({ id: profiles.userId })).length)
    // A profile an earlier run (no blob store) inserted: it gets its avatar now. Not a new row, so it adds nothing to `inserted`.
    for (const [userId, mediaId] of blobs ? Object.entries(SEED_AVATARS) : []) {
      await tx.update(profiles).set({ avatarMediaId: mediaId }).where(and(eq(profiles.userId, userId), eq(profiles.isSeed, true), isNull(profiles.avatarMediaId)))
    }
    inserted += await chunks(rows.posts, async (v) => (await tx.insert(posts).values(v).onConflictDoNothing({ target: posts.id }).returning({ id: posts.id })).length)
    inserted += await chunks(rows.postImages, async (v) => (await tx.insert(postImages).values(v).onConflictDoNothing({ target: [postImages.postId, postImages.position] }).returning({ id: postImages.postId })).length)
    inserted += await chunks(rows.comments, async (v) => (await tx.insert(comments).values(v).onConflictDoNothing({ target: comments.id }).returning({ id: comments.id })).length)
    inserted += await chunks(rows.likes, async (v) => (await tx.insert(likes).values(v).onConflictDoNothing({ target: [likes.postId, likes.userId] }).returning({ id: likes.postId })).length)
    // The market (MK.16): each listing is its post, so after the posts; its saves, ratings and uses after the people and the listing.
    // Their saves, ratings, uses and alerts are written only for a listing this run inserted: a later run must not bring back a review
    // or a save the server removed (and the counters, set by the rows, stay equal to them).
    const newListings = new Set<string>()
    inserted += await chunks(rows.listings, async (v) => {
      const done = await tx.insert(listings).values(v).onConflictDoNothing({ target: listings.postId }).returning({ id: listings.postId })
      for (const { id } of done) newListings.add(id)
      return done.length
    })
    const ofNew = <T extends { postId: string }>(table: T[]) => table.filter((r) => newListings.has(r.postId))
    inserted += await chunks(ofNew(rows.listingSaves), async (v) => (await tx.insert(listingSaves).values(v).onConflictDoNothing({ target: [listingSaves.postId, listingSaves.userId] }).returning({ id: listingSaves.postId })).length)
    inserted += await chunks(ofNew(rows.listingRatings), async (v) => (await tx.insert(listingRatings).values(v).onConflictDoNothing({ target: [listingRatings.postId, listingRatings.userId] }).returning({ id: listingRatings.postId })).length)
    inserted += await chunks(ofNew(rows.listingUses), async (v) => (await tx.insert(listingUses).values(v).onConflictDoNothing({ target: [listingUses.postId, listingUses.userId] }).returning({ id: listingUses.postId })).length)
    inserted += await chunks(rows.friendRequests, async (v) => (await tx.insert(friendRequests).values(v).onConflictDoNothing({ target: friendRequests.id }).returning({ id: friendRequests.id })).length)
    inserted += await chunks(rows.friendships, async (v) => (await tx.insert(friendships).values(v).onConflictDoNothing({ target: [friendships.userA, friendships.userB] }).returning({ id: friendships.userA })).length)
    inserted += await chunks(rows.conversations, async (v) => (await tx.insert(conversations).values(v).onConflictDoNothing({ target: conversations.id }).returning({ id: conversations.id })).length)
    inserted += await chunks(rows.conversationMembers, async (v) => (await tx.insert(conversationMembers).values(v).onConflictDoNothing({ target: conversationMembers.id }).returning({ id: conversationMembers.id })).length)
    // The mention rows and alerts of a message are written only when the message is new in this run: the server removes both
    // when a message is deleted or edited, and a second run must not bring them back.
    const newMessages = new Set<string>()
    inserted += await chunks(rows.messages, async (v) => {
      const done = await tx.insert(messages).values(v).onConflictDoNothing({ target: messages.id }).returning({ id: messages.id })
      for (const { id } of done) newMessages.add(id)
      return done.length
    })
    const alertsNow = rows.notifications.filter((n) => (n.messageId == null || newMessages.has(n.messageId)) && (!isListingAlert(n) || newListings.has(n.postId as string)))
    const mentionsNow = rows.mentions.filter((m) => m.sourceType !== 'message' || newMessages.has(m.sourceId))
    inserted += await chunks(alertsNow, async (v) => (await tx.insert(notifications).values(v).onConflictDoNothing({ target: notifications.id }).returning({ id: notifications.id })).length)
    inserted += await chunks(mentionsNow, async (v) => (await tx.insert(mentions).values(v).onConflictDoNothing({ target: [mentions.sourceType, mentions.sourceId, mentions.userId] }).returning({ id: mentions.userId })).length)
    await tx
      .insert(appMeta)
      .values({ key: SEED_VERSION_KEY, value: String(SEED_VERSION) })
      .onConflictDoUpdate({ target: appMeta.key, set: { value: sql`excluded.value` } })
    // Last, so a failed write rolls every row back. Originals before thumbnails (the order rule of `setStateTag`, kept here too).
    if (blobs) {
      const objects = seedObjects(rows.media.map((m) => m.id))
      for (const o of [...objects.filter((x) => x.key.startsWith('media/')), ...objects.filter((x) => x.key.startsWith('thumbs/'))]) {
        await blobs.put(o.key, o.body, o.contentType, 'attached')
      }
    }
    return { inserted, images: blobs !== undefined, ...(skippedChats.length > 0 ? { skipped: skippedChats } : {}) }
  })
}

/**
 * Removes from `rows` the seed direct chats whose `direct_key` a real (not seed) conversation already holds, with everything that
 * belongs to them. Returns one label per skipped chat (the two handles). Seed chats already in the database are not real ones.
 */
async function skipTakenDirects(tx: Tx, rows: SeedRows): Promise<string[]> {
  const keys = rows.conversations.flatMap((c) => (c.directKey ? [c.directKey] : []))
  if (keys.length === 0) return []
  const taken = new Set(
    (await tx.select({ key: conversations.directKey }).from(conversations).where(and(eq(conversations.isSeed, false), inArray(conversations.directKey, keys)))).map((r) => r.key),
  )
  if (taken.size === 0) return []
  const skipped = rows.conversations.filter((c) => c.directKey && taken.has(c.directKey))
  const ids = new Set(skipped.map((c) => c.id))
  const messageIds = new Set(rows.messages.filter((m) => ids.has(m.conversationId)).map((m) => m.id))
  rows.conversations = rows.conversations.filter((c) => !ids.has(c.id))
  rows.conversationMembers = rows.conversationMembers.filter((m) => !ids.has(m.conversationId))
  rows.messages = rows.messages.filter((m) => !ids.has(m.conversationId))
  rows.mentions = rows.mentions.filter((m) => m.sourceType !== 'message' || !messageIds.has(m.sourceId))
  rows.notifications = rows.notifications.filter((n) => n.messageId == null || !messageIds.has(n.messageId))
  return skipped.map((c) => seedChatPair(c.id))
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
