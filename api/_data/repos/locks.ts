// Row locks and counters shared by the posts, comments and likes repositories (PLAN M2.8). Server-only.
//
// Counters (`like_count`, `comment_count`) are recounted from the rows inside the same transaction that changes them,
// after taking a lock on the post row. The lock serializes every writer of one post (a like, an unlike, a comment, a
// comment delete), so a recount never misses a concurrent change and the counters can't drift or lose an update.
// Lock order, to rule out deadlocks: the person (`lockPerson`) before the post (`lockPost`), never the reverse.
import { eq, sql } from 'drizzle-orm'
import { DataError } from '../../../shared/domain/errors.ts'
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

/** The two counters of a post as stored now (the `post.counts` event carries both). */
export async function postCounts(tx: DbOrTx, postId: string): Promise<{ likeCount: number; commentCount: number }> {
  const [row] = await tx.select({ likeCount: posts.likeCount, commentCount: posts.commentCount }).from(posts).where(eq(posts.id, postId))
  return row ?? { likeCount: 0, commentCount: 0 }
}
