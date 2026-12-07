// Friends on the server (PLAN M2.9, SPEC §6.8, §6.10). Server-only; takes an injected Db.
//
// Every write locks both people's profile rows first, in `pairOf` order, so everything that happens between two people
// (a double tap, two devices, requests crossing in both directions) runs one at a time and can't deadlock. Each
// statement after the lock sees what the previous holder committed.
import { and, desc, eq, exists, gt, inArray, ne, not, or, sql } from 'drizzle-orm'
import { type IncomingRequest, LIST_MAX } from '../../../shared/data-api.ts'
import { DataError } from '../../../shared/domain/errors.ts'
import { newId } from '../../../shared/domain/ids.ts'
import type { FriendRequest, FriendState, User } from '../../../shared/domain/types.ts'
import { deriveFriendState, pairOf } from '../../../shared/rules/friends.ts'
import type { SessionUser } from '../../_auth/session.ts'
import type { Db, DbOrTx, Tx } from '../../_db/client.ts'
import { toFriendRequest, toUser } from '../../_db/mappers.ts'
import { type FriendRequestRow, friendRequests, friendships, notifications, profiles, user } from '../../_db/schema.ts'
import { notify, RATE } from './events.ts'
import { byName, requirePerson, selectPeople } from './people.ts'

/** Locks both profile rows. False when either person does not exist. */
async function lockPair(tx: Tx, a: string, b: string): Promise<boolean> {
  const { userA, userB } = pairOf(a, b)
  let found = true
  for (const id of [userA, userB]) {
    const rows = await tx.select({ id: profiles.userId }).from(profiles).where(eq(profiles.userId, id)).for('no key update')
    if (rows.length === 0) found = false
  }
  return found
}

const friendshipOf = (a: string, b: string) => {
  const { userA, userB } = pairOf(a, b)
  return and(eq(friendships.userA, userA), eq(friendships.userB, userB))
}

/** Requests between the two, in either direction. */
const requestsBetween = (a: string, b: string) =>
  or(and(eq(friendRequests.fromId, a), eq(friendRequests.toId, b)), and(eq(friendRequests.fromId, b), eq(friendRequests.toId, a)))

/** The friendship and the pending or accepted requests of a pair, newest request first. */
async function loadPair(db: DbOrTx, a: string, b: string) {
  const [friendship] = await db.select().from(friendships).where(friendshipOf(a, b))
  const rows = await db
    .select()
    .from(friendRequests)
    .where(and(requestsBetween(a, b), inArray(friendRequests.status, ['pending', 'accepted'])))
    .orderBy(desc(friendRequests.createdAt), desc(friendRequests.id))
  return { friendship, rows }
}

/** Accepts a pending request: the status, the friendship and the sender's alert. Call it with the pair locked. */
async function acceptPending(tx: Tx, request: FriendRequestRow, at: Date): Promise<FriendRequestRow> {
  const [updated] = await tx
    .update(friendRequests)
    .set({ status: 'accepted', respondedAt: at })
    .where(and(eq(friendRequests.id, request.id), eq(friendRequests.status, 'pending')))
    .returning()
  if (!updated) throw new DataError('conflict', 'This request is no longer open')
  await tx
    .insert(friendships)
    .values({ ...pairOf(updated.fromId, updated.toId), since: at, isSeed: false })
    .onConflictDoNothing({ target: [friendships.userA, friendships.userB] })
  await notify(tx, { recipientId: updated.fromId, type: 'friend_accept', actorId: updated.toId, requestId: updated.id }, at)
  return updated
}

const deleteRequestAlert = (tx: Tx, requestId: string) =>
  tx.delete(notifications).where(and(eq(notifications.requestId, requestId), eq(notifications.type, 'friend_request')))

/** The request the caller is answering, read again after locking the pair. Only its recipient gets it. */
async function lockIncoming(tx: Tx, me: SessionUser, requestId: string): Promise<FriendRequestRow> {
  const read = async () => (await tx.select().from(friendRequests).where(eq(friendRequests.id, requestId)))[0]
  const found = await read()
  if (!found) throw new DataError('not_found', 'Request not found')
  if (found.toId !== me.userId) throw new DataError('forbidden', 'This request was not sent to you')
  await lockPair(tx, found.fromId, found.toId)
  const fresh = await read()
  if (!fresh) throw new DataError('not_found', 'Request not found')
  return fresh
}

export function createFriendsServer(db: Db, opts: { now?: () => Date } = {}) {
  const now = () => opts.now?.() ?? new Date()

  /** True when `userId` and the outer query's `user` row are friends. */
  const isFriendOf = (userId: string) =>
    exists(
      db
        .select({ one: sql`1` })
        .from(friendships)
        .where(
          or(
            and(eq(friendships.userA, userId), eq(friendships.userB, user.id)),
            and(eq(friendships.userB, userId), eq(friendships.userA, user.id)),
          ),
        ),
    )

  const idsOfFriends = async (userId: string, limit?: number): Promise<string[]> => {
    const query = db
      .select()
      .from(friendships)
      .where(or(eq(friendships.userA, userId), eq(friendships.userB, userId)))
      .orderBy(desc(friendships.since), friendships.userA, friendships.userB)
    const rows = await (limit === undefined ? query : query.limit(limit))
    return rows.map((r) => (r.userA === userId ? r.userB : r.userA))
  }

  return {
    async state(me: SessionUser, otherId: string): Promise<FriendState> {
      if (otherId === me.userId) return { state: 'self' }
      await requirePerson(db, otherId)
      const { friendship, rows } = await loadPair(db, me.userId, otherId)
      return deriveFriendState(me.userId, otherId, {
        ...(friendship ? { friendship: { ...friendship, since: friendship.since.toISOString() } } : {}),
        requests: rows.map(toFriendRequest),
      })
    },

    /**
     * Sends a request. A pending request from the other person is accepted instead; between friends, or with the
     * sender's request already pending, the existing request comes back and nothing changes.
     */
    async send(me: SessionUser, toId: string): Promise<FriendRequest> {
      if (toId === me.userId) throw new DataError('invalid', 'You cannot send a request to yourself')
      const at = now()
      return db.transaction(async (tx) => {
        if (!(await lockPair(tx, me.userId, toId))) throw new DataError('not_found', 'Person not found')
        const { friendship, rows } = await loadPair(tx, me.userId, toId)
        if (friendship) {
          const accepted = rows.find((r) => r.status === 'accepted')
          if (accepted) return toFriendRequest(accepted)
          // Friends with no request on record (seed and welcome friendships): the same shape, nothing stored.
          const since = friendship.since.toISOString()
          const id = `friendship:${friendship.userA}:${friendship.userB}`
          return { id, fromId: me.userId, toId, status: 'accepted', createdAt: since, respondedAt: since }
        }
        const incoming = rows.find((r) => r.status === 'pending' && r.fromId === toId)
        if (incoming) return toFriendRequest(await acceptPending(tx, incoming, at))
        const outgoing = rows.find((r) => r.status === 'pending')
        if (outgoing) return toFriendRequest(outgoing)

        // `lockPair` holds the sender's profile row (what `lockPerson` locks), so this count is exact. Cancelled and
        // declined requests count too: send and cancel in a loop would otherwise alert without limit.
        const since = new Date(at.getTime() - RATE.friendRequests.windowMin * 60_000)
        const [recent] = await tx
          .select({ n: sql<number>`count(*)::int` })
          .from(friendRequests)
          .where(and(eq(friendRequests.fromId, me.userId), gt(friendRequests.createdAt, since)))
        if ((recent?.n ?? 0) >= RATE.friendRequests.max) {
          throw new DataError('rate_limited', 'You are sending requests too fast. Try again in a few minutes.')
        }

        const [created] = await tx
          .insert(friendRequests)
          .values({ id: newId(), fromId: me.userId, toId, status: 'pending', createdAt: at, isSeed: false })
          .returning()
        await notify(tx, { recipientId: toId, type: 'friend_request', actorId: me.userId, requestId: created!.id }, at)
        return toFriendRequest(created!)
      })
    },

    /** Cancels the caller's own pending request to `toId` and removes its alert; nothing pending is fine. */
    async cancel(me: SessionUser, toId: string): Promise<void> {
      const at = now()
      await db.transaction(async (tx) => {
        await lockPair(tx, me.userId, toId)
        const cancelled = await tx
          .update(friendRequests)
          .set({ status: 'cancelled', respondedAt: at })
          .where(and(eq(friendRequests.fromId, me.userId), eq(friendRequests.toId, toId), eq(friendRequests.status, 'pending')))
          .returning({ id: friendRequests.id })
        for (const { id } of cancelled) await deleteRequestAlert(tx, id)
      })
    },

    /** Recipient only. Accepting again changes nothing (and does not undo a later unfriend). */
    async accept(me: SessionUser, requestId: string): Promise<void> {
      const at = now()
      await db.transaction(async (tx) => {
        const request = await lockIncoming(tx, me, requestId)
        if (request.status === 'accepted') return
        await acceptPending(tx, request, at)
      })
    },

    /** Recipient only. Declining a declined or cancelled request changes nothing. */
    async decline(me: SessionUser, requestId: string): Promise<void> {
      const at = now()
      await db.transaction(async (tx) => {
        const request = await lockIncoming(tx, me, requestId)
        if (request.status === 'accepted') throw new DataError('conflict', 'This request was already accepted')
        if (request.status !== 'pending') return
        await tx.update(friendRequests).set({ status: 'declined', respondedAt: at }).where(eq(friendRequests.id, request.id))
        await deleteRequestAlert(tx, request.id)
      })
    },

    async unfriend(me: SessionUser, otherId: string): Promise<void> {
      await db.transaction(async (tx) => {
        await lockPair(tx, me.userId, otherId)
        await tx.delete(friendships).where(friendshipOf(me.userId, otherId))
      })
    },

    /** A person's friends, by name, at most `LIST_MAX`. */
    async friendsOf(userId: string): Promise<User[]> {
      await requirePerson(db, userId)
      const rows = await selectPeople(db)
        .where(isFriendOf(userId))
        .orderBy(...byName())
        .limit(LIST_MAX)
      return rows.map((r) => toUser(r.u, r.p))
    },

    /** Newest friendship first, at most `LIST_MAX`. */
    async friendIds(userId: string): Promise<string[]> {
      await requirePerson(db, userId)
      return idsOfFriends(userId, LIST_MAX)
    },

    /** Pending requests to the caller, newest first, at most `LIST_MAX`. */
    async incoming(me: SessionUser): Promise<IncomingRequest[]> {
      const rows = await db
        .select({ r: friendRequests, u: user, p: profiles })
        .from(friendRequests)
        .innerJoin(user, eq(user.id, friendRequests.fromId))
        .innerJoin(profiles, eq(profiles.userId, friendRequests.fromId))
        .where(and(eq(friendRequests.toId, me.userId), eq(friendRequests.status, 'pending')))
        .orderBy(desc(friendRequests.createdAt), desc(friendRequests.id))
        .limit(LIST_MAX)
      return rows.map((row) => ({ request: toFriendRequest(row.r), from: toUser(row.u, row.p) }))
    },

    /** Not the caller, not a friend, no pending request either way: most mutual friends first, then by name. */
    async suggestions(me: SessionUser, limit: number): Promise<User[]> {
      const mine = await idsOfFriends(me.userId)
      const pending = exists(
        db
          .select({ one: sql`1` })
          .from(friendRequests)
          .where(
            and(
              eq(friendRequests.status, 'pending'),
              or(
                and(eq(friendRequests.fromId, me.userId), eq(friendRequests.toId, user.id)),
                and(eq(friendRequests.toId, me.userId), eq(friendRequests.fromId, user.id)),
              ),
            ),
          ),
      )
      const mutualFriends = or(
        and(eq(friendships.userA, user.id), inArray(friendships.userB, mine)),
        and(eq(friendships.userB, user.id), inArray(friendships.userA, mine)),
      )
      // With no friends there is nothing to count (and a constant in ORDER BY would read as a column position).
      const mutual = mine.length === 0 ? [] : [desc(sql`(select count(*) from ${friendships} where ${mutualFriends})`)]
      const rows = await selectPeople(db)
        .where(and(ne(user.id, me.userId), not(isFriendOf(me.userId)), not(pending)))
        .orderBy(...mutual, ...byName())
        .limit(limit)
      return rows.map((r) => toUser(r.u, r.p))
    },
  }
}
export type FriendsServer = ReturnType<typeof createFriendsServer>
