// Removes the seed world (SPEC §8.4, PLAN M2.5): every `is_seed` row and the seed people, and what cascades from them.
// Real people keep their own rows. A real like, comment or alert that points at seed content goes with it (the foreign
// keys cascade); so does a real friendship with a seed person. Run it with `npm run db:unseed`.
//
// A seed person's seats in conversations cascade away with them (RC.7): a conversation nobody is in any more is deleted (with its
// mention rows and image media rows), and a group left with no active owner goes to `nextOwner` (`repairConversations`).
//
// The cascades do not touch `posts.like_count` / `comment_count`, so a real post that loses likes or comments of seed
// people (simulated activity, Act as) is recounted in the same transaction (M2.8 review).
import { asc, eq, inArray, or } from 'drizzle-orm'
import { recountComments, recountLikes } from '../_data/repos/locks.ts'
import { repairConversations } from '../_data/repos/chat-groups.ts'
import { sweepMentions } from '../_data/repos/mentions.ts'
import type { Db } from './client.ts'
import { appMeta, comments, conversationMembers, friendRequests, friendships, likes, notifications, posts, profiles, user } from './schema.ts'
import { SEED_VERSION_KEY } from './seed/version.ts'

/** Deletes the seed content in one transaction. `deleted` counts the rows named by `is_seed` plus the seed people. */
export async function unseed(db: Db): Promise<{ deleted: number }> {
  return db.transaction(async (tx) => {
    // The posts that may stay but lose likes or comments: those of seed people, or rows flagged as seed.
    const seedPeople = tx.select({ id: profiles.userId }).from(profiles).where(eq(profiles.isSeed, true))
    const liked = await tx.select({ id: likes.postId }).from(likes).where(or(eq(likes.isSeed, true), inArray(likes.userId, seedPeople)))
    const commented = await tx
      .select({ id: comments.postId })
      .from(comments)
      .where(or(eq(comments.isSeed, true), inArray(comments.authorId, seedPeople)))
    const touched = [...new Set([...liked, ...commented].map((row) => row.id))]
    const seatsLost = (await tx.select({ id: conversationMembers.conversationId }).from(conversationMembers).where(inArray(conversationMembers.userId, seedPeople))).map((r) => r.id)

    let deleted = 0
    // Children first, so each count is the rows the flag named and not rows a cascade took with them.
    deleted += (await tx.delete(notifications).where(eq(notifications.isSeed, true)).returning({ id: notifications.id })).length
    deleted += (await tx.delete(likes).where(eq(likes.isSeed, true)).returning({ id: likes.postId })).length
    deleted += (await tx.delete(comments).where(eq(comments.isSeed, true)).returning({ id: comments.id })).length
    deleted += (await tx.delete(friendships).where(eq(friendships.isSeed, true)).returning({ id: friendships.userA })).length
    deleted += (await tx.delete(friendRequests).where(eq(friendRequests.isSeed, true)).returning({ id: friendRequests.id })).length
    deleted += (await tx.delete(posts).where(eq(posts.isSeed, true)).returning({ id: posts.id })).length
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
    return { deleted }
  })
}
