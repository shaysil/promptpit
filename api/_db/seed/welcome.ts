// The welcome package (SPEC §6.2): at sign-up a few seeded people become the new account's friends and one sends it a
// pending friend request, so the Friends tab and Alerts are alive from the first minute. Every row is seed content
// (`is_seed`), so unseed removes it. Seeded people never act on their own after that.
import { and, eq, inArray } from 'drizzle-orm'
import { pairOf } from '../../../shared/rules/friends.ts'
import type { DbOrTx } from '../client.ts'
import { friendRequests, friendships, notifications, profiles } from '../schema.ts'
import { U } from './users.ts'

export const WELCOME_PACKAGE: { friends: readonly string[]; requestFrom: string } = {
  // Two English names and two Hebrew names. Not Dana: the demo student is a person to sign in as, not a host.
  friends: [U.maya, U.omar, U.yael, U.noam],
  requestFrom: U.priya,
}

/**
 * Gives `userId` the welcome friends and the pending request (plus its `friend_request` alert). Idempotent: rows have
 * fixed ids or keys, so a second call adds nothing, even if the person has since answered the request. Seed people who
 * do not exist (an unseeded or partly unseeded database) are skipped. Atomic: it runs in its own transaction (a savepoint
 * inside the caller's), so a failure part-way leaves nothing behind. Call it inside the sign-up transaction.
 */
export async function applyWelcomePackage(
  db: DbOrTx,
  userId: string,
  now: Date,
): Promise<{ friends: number; requests: number }> {
  return db.transaction(async (tx) => {
    const wanted = [...WELCOME_PACKAGE.friends, WELCOME_PACKAGE.requestFrom].filter((id) => id !== userId)
    const present = new Set(
      (
        await tx
          .select({ id: profiles.userId })
          .from(profiles)
          .where(and(inArray(profiles.userId, wanted), eq(profiles.isSeed, true)))
      ).map((row) => row.id),
    )

    const friendIds = WELCOME_PACKAGE.friends.filter((id) => id !== userId && present.has(id))
    let friends = 0
    if (friendIds.length > 0) {
      const inserted = await tx
        .insert(friendships)
        .values(friendIds.map((id) => ({ ...pairOf(userId, id), since: now, isSeed: true })))
        .onConflictDoNothing({ target: [friendships.userA, friendships.userB] })
        .returning({ userA: friendships.userA })
      friends = inserted.length
    }

    let requests = 0
    const from = WELCOME_PACKAGE.requestFrom
    if (from !== userId && present.has(from)) {
      const requestId = `welcome-req-${userId}`
      const inserted = await tx
        .insert(friendRequests)
        .values({ id: requestId, fromId: from, toId: userId, status: 'pending', createdAt: now, isSeed: true })
        .onConflictDoNothing({ target: friendRequests.id })
        .returning({ id: friendRequests.id })
      requests = inserted.length
      if (requests > 0) {
        await tx
          .insert(notifications)
          .values({
            id: `welcome-ntf-${userId}`,
            recipientId: userId,
            type: 'friend_request',
            actorIds: [from],
            requestId,
            createdAt: now,
            updatedAt: now,
            isSeed: true,
          })
          .onConflictDoNothing({ target: notifications.id })
      }
    }
    return { friends, requests }
  })
}
