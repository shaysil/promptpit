// Removes the seed world (SPEC §8.4, PLAN M2.5): every `is_seed` row and the seed people, and what cascades from them.
// Real people keep their own rows. A real like, comment or alert that points at seed content goes with it (the foreign
// keys cascade); so does a real friendship with a seed person. Run it with `npm run db:unseed`.
import { eq, inArray } from 'drizzle-orm'
import type { Db } from './client.ts'
import { appMeta, comments, friendRequests, friendships, likes, notifications, posts, profiles, user } from './schema.ts'
import { SEED_VERSION_KEY } from './seed/version.ts'

/** Deletes the seed content in one transaction. `deleted` counts the rows named by `is_seed` plus the seed people. */
export async function unseed(db: Db): Promise<{ deleted: number }> {
  return db.transaction(async (tx) => {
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
    await tx.delete(appMeta).where(eq(appMeta.key, SEED_VERSION_KEY))
    return { deleted }
  })
}
