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
// media:orphans -- --delete` lists and removes (`npm run media:orphans -- --delete --remote` after a `--remote` run), never
// a row that points at a missing object. Without a store the objects stay and `objectsLeft` says how many images they belong to.
// The steps are separate (`unseedRows`, `deleteMediaObjects`) so the demo reset can close sockets and seed again before it
// touches the bucket, and a bucket failure cannot stop the reset.
//
// SHARED KEYS: the seed's object keys are the same for every database that uses a bucket, and the local `-dev` bucket serves
// the dev database and the e2e database. Unseeding one of them therefore removes objects the other still points at; the dev
// reset or `npm run db:seed` on that database puts them back.
//
// The cascades do not touch `posts.like_count` / `comment_count`, so a real post that loses likes or comments of seed
// people (simulated activity, Act as) is recounted in the same transaction (M2.8 review).
//
// The market (MK.16): the `is_seed` saves, ratings, uses and listings are deleted by name, so `deleted` counts them (`market_actions`
// has no `is_seed`: it is a log, and its rows go with their person). A real listing that a seed person saved, rated or used (Act as)
// loses those rows to the cascade of the person, so its `save_count`, `used_count`, `rating_count` and `rating_sum` are recounted
// from the rows, under a lock on the post row, in the same transaction.
import { and, asc, count, eq, inArray, or } from 'drizzle-orm'
import { mediaKey, thumbKey, uploadKey } from '../../shared/rules/media.ts'
import type { BlobStore } from '../_lib/blob-store.ts'
import { recountComments, recountLikes, recountListing } from '../_data/repos/locks.ts'
import { deleteConversation, repairConversations } from '../_data/repos/chat-groups.ts'
import { sweepMentions } from '../_data/repos/mentions.ts'
import type { Db } from './client.ts'
import { appMeta, comments, conversationMembers, conversations, friendRequests, friendships, likes, listingRatings, listings, listingSaves, listingUses, media, messages, notifications, posts, profiles, user } from './schema.ts'
import { SEED_VERSION_KEY } from './seed/version.ts'

/** What `unseed` did. `media` is how many images went; `objectsLeft` is how many of them still have objects in a bucket (no store given). */
export interface UnseedResult {
  deleted: number
  media: number
  objectsLeft: number
}

/**
 * Deletes the seed content in one transaction and returns the ids of the deleted images (their objects are still in the
 * bucket: `deleteMediaObjects`). `deleted` counts the rows named by `is_seed` (the image rows too) plus the seed people.
 */
export async function unseedRows(db: Db): Promise<{ deleted: number; mediaIds: string[] }> {
  return db.transaction(async (tx) => {
    // Lock the seed posts first, in id order: a live save or rating locks the post and then updates the listing, so deleting a seed
    // listing before its post would take the two locks in the other order and could deadlock with it.
    await tx.select({ id: posts.id }).from(posts).where(eq(posts.isSeed, true)).orderBy(asc(posts.id)).for('update')
    // The seed people's `user` rows too, so a person is not deleted under a write that is inserting a row for them.
    await tx.select({ id: user.id }).from(user).where(inArray(user.id, tx.select({ id: profiles.userId }).from(profiles).where(eq(profiles.isSeed, true)))).orderBy(asc(user.id)).for('update')
    // The posts that may stay but lose likes or comments: those of seed people, or rows flagged as seed.
    const seedPeople = tx.select({ id: profiles.userId }).from(profiles).where(eq(profiles.isSeed, true))
    const liked = await tx.select({ id: likes.postId }).from(likes).where(or(eq(likes.isSeed, true), inArray(likes.userId, seedPeople)))
    const commented = await tx
      .select({ id: comments.postId })
      .from(comments)
      .where(or(eq(comments.isSeed, true), inArray(comments.authorId, seedPeople)))
    const touched = [...new Set([...liked, ...commented].map((row) => row.id))]
    // The listings that may stay but lose saves, ratings or uses: the rows are flagged, or belong to a seed person.
    const engagedBy = async (table: typeof listingSaves | typeof listingRatings | typeof listingUses) =>
      (await tx.select({ id: table.postId }).from(table).where(or(eq(table.isSeed, true), inArray(table.userId, seedPeople)))).map((r) => r.id)
    const engaged = [...new Set([...(await engagedBy(listingSaves)), ...(await engagedBy(listingRatings)), ...(await engagedBy(listingUses))])]
    // The images to remove: every seed row, and any other row a seed person owns (a chat image sent while acting as them).
    const mediaIds = (await tx.select({ id: media.id }).from(media).where(or(eq(media.isSeed, true), inArray(media.ownerId, seedPeople)))).map((r) => r.id)
    const seatsLost = (await tx.select({ id: conversationMembers.conversationId }).from(conversationMembers).where(inArray(conversationMembers.userId, seedPeople))).map((r) => r.id)

    let deleted = 0
    // Children first, so each count is the rows the flag named and not rows a cascade took with them.
    deleted += (await tx.delete(notifications).where(eq(notifications.isSeed, true)).returning({ id: notifications.id })).length
    // The seed chats (RC.21), through `deleteConversation`: it also removes the message mentions (no foreign key) and the media rows
    // of any image a real person sent into a seed group (their objects are in `mediaIds`). Counted by the flag, before the cascade.
    const seedChats = (await tx.select({ id: conversations.id }).from(conversations).where(eq(conversations.isSeed, true)).orderBy(asc(conversations.id))).map((r) => r.id)
    const flagged = async (table: typeof messages | typeof conversationMembers) =>
      seedChats.length === 0 ? 0 : ((await tx.select({ n: count() }).from(table).where(and(eq(table.isSeed, true), inArray(table.conversationId, seedChats))))[0]?.n ?? 0)
    deleted += (await flagged(messages)) + (await flagged(conversationMembers)) + seedChats.length
    for (const id of seedChats) for (const mediaId of await deleteConversation(tx, id)) if (!mediaIds.includes(mediaId)) mediaIds.push(mediaId)
    // A flagged message or seat in a conversation that is not a seed one (none is written today) goes too.
    deleted += (await tx.delete(messages).where(eq(messages.isSeed, true)).returning({ id: messages.id })).length
    deleted += (await tx.delete(conversationMembers).where(eq(conversationMembers.isSeed, true)).returning({ id: conversationMembers.id })).length
    deleted += (await tx.delete(likes).where(eq(likes.isSeed, true)).returning({ id: likes.postId })).length
    deleted += (await tx.delete(comments).where(eq(comments.isSeed, true)).returning({ id: comments.id })).length
    deleted += (await tx.delete(friendships).where(eq(friendships.isSeed, true)).returning({ id: friendships.userA })).length
    deleted += (await tx.delete(friendRequests).where(eq(friendRequests.isSeed, true)).returning({ id: friendRequests.id })).length
    deleted += (await tx.delete(listingSaves).where(eq(listingSaves.isSeed, true)).returning({ id: listingSaves.postId })).length
    deleted += (await tx.delete(listingRatings).where(eq(listingRatings.isSeed, true)).returning({ id: listingRatings.postId })).length
    deleted += (await tx.delete(listingUses).where(eq(listingUses.isSeed, true)).returning({ id: listingUses.postId })).length
    deleted += (await tx.delete(listings).where(eq(listings.isSeed, true)).returning({ id: listings.postId })).length
    deleted += (await tx.delete(posts).where(eq(posts.isSeed, true)).returning({ id: posts.id })).length
    deleted += (await tx.delete(media).where(eq(media.isSeed, true)).returning({ id: media.id })).length // after the posts: post_images cascade from both
    // The seed people: deleting the user cascades to the profile, and to anything of theirs that is left.
    const people = tx.select({ id: profiles.userId }).from(profiles).where(eq(profiles.isSeed, true))
    deleted += (await tx.delete(user).where(inArray(user.id, people)).returning({ id: user.id })).length
    await tx.delete(profiles).where(eq(profiles.isSeed, true)) // a seed profile whose user row was already gone
    await repairConversations(tx, seatsLost) // the objects of deleted images are left to `npm run media:orphans`
    await sweepMentions(tx) // `mentions.source_id` has no foreign key: drop the rows of the posts and comments just deleted
    await tx.delete(appMeta).where(eq(appMeta.key, SEED_VERSION_KEY))

    // The touched posts and listings that are still there, locked in id order (one pass, so two locks are never taken in the other
    // order), then recounted from their rows.
    const lockIds = [...new Set([...touched, ...engaged])]
    if (lockIds.length > 0) {
      const kept = await tx.select({ id: posts.id }).from(posts).where(inArray(posts.id, lockIds)).orderBy(asc(posts.id)).for('no key update')
      for (const { id } of kept) {
        if (touched.includes(id)) {
          await recountLikes(tx, id)
          await recountComments(tx, id)
        }
        if (engaged.includes(id)) await recountListing(tx, id)
      }
    }
    return { deleted, mediaIds }
  })
}

/** What to run when objects are left: the orphans script, with `--remote` after a `--remote` run. */
export const ORPHANS_COMMAND = 'npm run media:orphans -- --delete'
export const ORPHANS_COMMAND_REMOTE = 'npm run media:orphans -- --delete --remote'

/** Deletes the objects (`media/`, `thumbs/`, staging) of images whose rows are gone. A failure names its error name only (an AWS message can carry request details). */
export async function deleteMediaObjects(blobs: BlobStore, mediaIds: readonly string[], remote = false): Promise<void> {
  const keys = mediaIds.flatMap((id) => [mediaKey(id), thumbKey(id), uploadKey(id)])
  if (keys.length === 0) return
  try {
    await blobs.delete(keys)
  } catch (error) {
    throw new Error(`The seed rows were deleted but the image objects were not (${error instanceof Error ? error.name : 'unknown error'}). Run ${remote ? ORPHANS_COMMAND_REMOTE : ORPHANS_COMMAND}.`, { cause: error })
  }
}

/** Deletes the seed rows, then the objects of the deleted images when a blob store is given. */
export async function unseed(db: Db, blobs?: BlobStore, remote = false): Promise<UnseedResult> {
  const result = await unseedRows(db)
  if (blobs) await deleteMediaObjects(blobs, result.mediaIds, remote)
  return { deleted: result.deleted, media: result.mediaIds.length, objectsLeft: blobs ? 0 : result.mediaIds.length }
}
