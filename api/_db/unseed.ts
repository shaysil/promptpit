// Removes the seed world (SPEC §8.4, PLAN M2.5): every `is_seed` row and the seed people, and what cascades from them.
// Real people keep their own rows. A real like, comment or alert that points at seed content goes with it (the foreign
// keys cascade); so does a real friendship with a seed person. Run it with `npm run db:unseed`.
//
// A seed person's seats in conversations cascade away with them (RC.7): a conversation nobody is in any more is deleted (with its
// mention rows and image media rows), and a group left with no active owner goes to `nextOwner` (`repairConversations`).
//
// Images (IM.21): the `media` rows of the seed (`is_seed`, and any row a seed person owns) are deleted with the rest, in the
// same transaction; then, after the commit, their objects (`media/<id>`, `thumbs/<id>.webp`, and a staging `uploads/<id>`)
// are deleted from the blob store. Rows first: a failure in between leaves objects that no row owns, which `npm run
// media:orphans` lists and removes, never a row that points at a missing object. Without a store the objects stay and
// `objectsLeft` says how many images they belong to.
//
// The cascades do not touch `posts.like_count` / `comment_count`, so a real post that loses likes or comments of seed
// people (simulated activity, Act as) is recounted in the same transaction (M2.8 review).
import { asc, eq, inArray, or } from 'drizzle-orm'
import { mediaKey, thumbKey, uploadKey } from '../../shared/rules/media.ts'
import type { BlobStore } from '../_lib/blob-store.ts'
import { recountComments, recountLikes } from '../_data/repos/locks.ts'
import { repairConversations } from '../_data/repos/chat-groups.ts'
import { sweepMentions } from '../_data/repos/mentions.ts'
import type { Db } from './client.ts'
import { appMeta, comments, conversationMembers, friendRequests, friendships, likes, media, notifications, posts, profiles, user } from './schema.ts'
import { SEED_VERSION_KEY } from './seed/version.ts'

/** What `unseed` did. `media` is how many images went; `objectsLeft` is how many of them still have objects in a bucket (no store given). */
export interface UnseedResult {
  deleted: number
  media: number
  objectsLeft: number
}

/**
 * Deletes the seed content in one transaction, then the objects of the deleted images when a blob store is given.
 * `deleted` counts the rows named by `is_seed` (the image rows too) plus the seed people.
 */
export async function unseed(db: Db, blobs?: BlobStore): Promise<UnseedResult> {
  const result = await db.transaction(async (tx) => {
    // The posts that may stay but lose likes or comments: those of seed people, or rows flagged as seed.
    const seedPeople = tx.select({ id: profiles.userId }).from(profiles).where(eq(profiles.isSeed, true))
    const liked = await tx.select({ id: likes.postId }).from(likes).where(or(eq(likes.isSeed, true), inArray(likes.userId, seedPeople)))
    const commented = await tx
      .select({ id: comments.postId })
      .from(comments)
      .where(or(eq(comments.isSeed, true), inArray(comments.authorId, seedPeople)))
    const touched = [...new Set([...liked, ...commented].map((row) => row.id))]
    // The images to remove: every seed row, and any other row a seed person owns (a chat image sent while acting as them).
    const mediaIds = (await tx.select({ id: media.id }).from(media).where(or(eq(media.isSeed, true), inArray(media.ownerId, seedPeople)))).map((r) => r.id)
    const seatsLost = (await tx.select({ id: conversationMembers.conversationId }).from(conversationMembers).where(inArray(conversationMembers.userId, seedPeople))).map((r) => r.id)

    let deleted = 0
    // Children first, so each count is the rows the flag named and not rows a cascade took with them.
    deleted += (await tx.delete(notifications).where(eq(notifications.isSeed, true)).returning({ id: notifications.id })).length
    deleted += (await tx.delete(likes).where(eq(likes.isSeed, true)).returning({ id: likes.postId })).length
    deleted += (await tx.delete(comments).where(eq(comments.isSeed, true)).returning({ id: comments.id })).length
    deleted += (await tx.delete(friendships).where(eq(friendships.isSeed, true)).returning({ id: friendships.userA })).length
    deleted += (await tx.delete(friendRequests).where(eq(friendRequests.isSeed, true)).returning({ id: friendRequests.id })).length
    deleted += (await tx.delete(posts).where(eq(posts.isSeed, true)).returning({ id: posts.id })).length
    deleted += (await tx.delete(media).where(eq(media.isSeed, true)).returning({ id: media.id })).length // after the posts: post_images cascade from both
    // The seed people: deleting the user cascades to the profile, and to anything of theirs that is left.
    const people = tx.select({ id: profiles.userId }).from(profiles).where(eq(profiles.isSeed, true))
    deleted += (await tx.delete(user).where(inArray(user.id, people)).returning({ id: user.id })).length
    await tx.delete(profiles).where(eq(profiles.isSeed, true)) // a seed profile whose user row was already gone
    await repairConversations(tx, seatsLost) // the objects of deleted images are left to `npm run media:orphans`
    await sweepMentions(tx) // `mentions.source_id` has no foreign key: drop the rows of the posts and comments just deleted
    await tx.delete(appMeta).where(eq(appMeta.key, SEED_VERSION_KEY))

    // The touched posts that are still there, locked in id order, then recounted from their rows.
    if (touched.length > 0) {
      const kept = await tx.select({ id: posts.id }).from(posts).where(inArray(posts.id, touched)).orderBy(asc(posts.id)).for('no key update')
      for (const { id } of kept) {
        await recountLikes(tx, id)
        await recountComments(tx, id)
      }
    }
    return { deleted, mediaIds }
  })

  const keys = result.mediaIds.flatMap((id) => [mediaKey(id), thumbKey(id), uploadKey(id)])
  if (blobs && keys.length > 0) {
    try {
      await blobs.delete(keys)
    } catch (error) {
      // The rows are gone for good. Name the way out; the cause is only its name (an AWS message can carry request details).
      throw new Error(`The seed rows were deleted but the image objects were not (${error instanceof Error ? error.name : 'unknown error'}). Run npm run media:orphans -- --delete.`, { cause: error })
    }
  }
  return { deleted: result.deleted, media: result.mediaIds.length, objectsLeft: blobs ? 0 : result.mediaIds.length }
}
