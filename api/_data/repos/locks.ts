// Row locks and counters shared by the posts, comments and likes repositories (PLAN M2.8). Server-only.
//
// Counters (`like_count`, `comment_count`) are recounted from the rows inside the same transaction that changes them,
// after taking a lock on the post row. The lock serializes every writer of one post (a like, an unlike, a comment, a
// comment delete), so a recount never misses a concurrent change and the counters can't drift or lose an update.
// Lock order, to rule out deadlocks: the person (`lockPerson`) before the post (`lockPost`), never the reverse.
import { eq, inArray, sql } from 'drizzle-orm'
import { DataError } from '../../../shared/domain/errors.ts'
import { DEFAULT_REACTION, isReaction, REACTIONS, REACTIONS_UI, type Reaction, topReactions } from '../../../shared/rules/reactions.ts'
import type { DbOrTx, Tx } from '../../_db/client.ts'
import { comments, likes, listingRatings, listings, listingSaves, listingUses, posts, profiles } from '../../_db/schema.ts'

/** Locks the post row (`FOR NO KEY UPDATE`: foreign-key checks by other writers are not blocked). 404 when it is gone. */
export async function lockPost(tx: Tx, postId: string): Promise<{ id: string; authorId: string }> {
  const [row] = await tx
    .select({ id: posts.id, authorId: posts.authorId })
    .from(posts)
    .where(eq(posts.id, postId))
    .for('no key update')
  if (!row) throw new DataError('not_found', 'Post not found')
  return row
}

/**
 * Locks the person's profile row, so one person's rate-limit count and insert can't interleave with another request of
 * theirs (two tabs, a double tap): the count is exact.
 */
export async function lockPerson(tx: Tx, userId: string): Promise<void> {
  const rows = await tx.select({ id: profiles.userId }).from(profiles).where(eq(profiles.userId, userId)).for('no key update')
  if (rows.length === 0) throw new DataError('unauthenticated', 'Sign in first')
}

/** Sets `like_count` to the number of like rows. Call it with the post locked. */
export async function recountLikes(tx: Tx, postId: string): Promise<number> {
  const [row] = await tx
    .update(posts)
    .set({ likeCount: sql`(select count(*)::int from ${likes} where ${likes.postId} = ${postId})` })
    .where(eq(posts.id, postId))
    .returning({ n: posts.likeCount })
  return row?.n ?? 0
}

/** Sets `comment_count` to the number of comment rows. Call it with the post locked. */
export async function recountComments(tx: Tx, postId: string): Promise<number> {
  const [row] = await tx
    .update(posts)
    .set({ commentCount: sql`(select count(*)::int from ${comments} where ${comments.postId} = ${postId})` })
    .where(eq(posts.id, postId))
    .returning({ n: posts.commentCount })
  return row?.n ?? 0
}

/**
 * Sets the four counters of a listing (`save_count`, `used_count`, `rating_count`, `rating_sum`) to what its rows say. Call it with
 * the post locked (`lockPost`, like `recountLikes`); nothing happens when the post has no listing. Used by the seed removal, which
 * deletes rows of people without going through the engagement repo.
 */
export async function recountListing(tx: Tx, postId: string): Promise<void> {
  await tx
    .update(listings)
    .set({
      saveCount: sql`(select count(*)::int from ${listingSaves} where ${listingSaves.postId} = ${postId})`,
      usedCount: sql`(select count(*)::int from ${listingUses} where ${listingUses.postId} = ${postId})`,
      ratingCount: sql`(select count(*)::int from ${listingRatings} where ${listingRatings.postId} = ${postId})`,
      ratingSum: sql`(select coalesce(sum(${listingRatings.stars}), 0)::int from ${listingRatings} where ${listingRatings.postId} = ${postId})`,
    })
    .where(eq(listings.postId, postId))
}

/** How many people used each reaction on the post: one grouped query (UX-spec §9.3). A reaction nobody used is missing. */
export async function reactionCounts(tx: DbOrTx, postId: string): Promise<Partial<Record<Reaction, number>>> {
  const rows = await tx
    .select({ reaction: likes.reaction, n: sql<number>`count(*)::int` })
    .from(likes)
    .where(eq(likes.postId, postId))
    .groupBy(likes.reaction)
  const counts: Partial<Record<Reaction, number>> = {}
  for (const r of rows) if (isReaction(r.reaction)) counts[r.reaction] = r.n
  return counts
}

/** The top reactions of a post, or `undefined` when no one used anything but `like` (such a post looks as before). */
export function topReactionsOf(counts: Partial<Record<Reaction, number>>): Reaction[] | undefined {
  const other = REACTIONS.some((r) => r !== DEFAULT_REACTION && (counts[r] ?? 0) > 0)
  return other ? topReactions(counts, REACTIONS_UI.topMax) : undefined
}

/**
 * The top reactions of each of `postIds`, from one grouped query whatever the number of posts. A post with no reaction other than
 * `like` (or none at all) is absent, so its card looks as before.
 */
export async function topReactionsByPost(tx: DbOrTx, postIds: string[]): Promise<Record<string, Reaction[]>> {
  if (postIds.length === 0) return {}
  const rows = await tx
    .select({ postId: likes.postId, reaction: likes.reaction, n: sql<number>`count(*)::int` })
    .from(likes)
    .where(inArray(likes.postId, postIds))
    .groupBy(likes.postId, likes.reaction)
  const byPost = new Map<string, Partial<Record<Reaction, number>>>()
  for (const r of rows) {
    if (!isReaction(r.reaction)) continue
    const counts = byPost.get(r.postId) ?? {}
    counts[r.reaction] = r.n
    byPost.set(r.postId, counts)
  }
  const top: Record<string, Reaction[]> = {}
  for (const [postId, counts] of byPost) {
    const reactions = topReactionsOf(counts)
    if (reactions) top[postId] = reactions
  }
  return top
}

/**
 * The counters of a post as stored now, plus its top reactions (the `post.counts` event carries all three; `reactions` is left
 * out, never `[]`, when only `like` reactions exist, because a client reads "absent" as "no other reaction").
 */
export async function postCounts(
  tx: DbOrTx,
  postId: string,
): Promise<{ likeCount: number; commentCount: number; reactions?: Reaction[] }> {
  const [row] = await tx.select({ likeCount: posts.likeCount, commentCount: posts.commentCount }).from(posts).where(eq(posts.id, postId))
  const reactions = topReactionsOf(await reactionCounts(tx, postId))
  return { ...(row ?? { likeCount: 0, commentCount: 0 }), ...(reactions ? { reactions } : {}) }
}
