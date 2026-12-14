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
import { directKey } from '../../../shared/rules/chat.ts'
import { deriveFriendState, pairOf } from '../../../shared/rules/friends.ts'
import type { SessionUser } from '../../_auth/session.ts'
import type { Db, DbOrTx, Tx } from '../../_db/client.ts'
import { toFriendRequest, toUser } from '../../_db/mappers.ts'
import { conversations, type FriendRequestRow, friendRequests, friendships, notifications, profiles, user } from '../../_db/schema.ts'
import { Outbox } from '../../_realtime/publisher.ts'
import type { RouteDeps } from '../routes/deps.ts'
import { bannedAmong } from './chat.ts'
import { flushOutbox, notify, RATE } from './events.ts'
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

/** The `user` row of the query is not an admin-blocked account (SPEC §6.12). A blocked account is not offered for a new interaction. */
const notBlocked = sql`${user.banned} is not true`

/** Refuses a request to or from an admin-blocked account. The friendship and request rows stay, so unblocking restores them. */
async function refuseBlocked(tx: Tx, id: string): Promise<void> {
  if ((await bannedAmong(tx, [id])).has(id)) throw new DataError('forbidden', 'This account is blocked', 'blocked')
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

/**
 * A friendship began or ended (RC.7): the hub forgets the friend list and the online setting it cached for both people (before any
 * event, `Outbox.flush`), and the two people refetch their direct conversation, whose composer and online dot depend on it.
 */
async function friendshipChanged(tx: Tx, outbox: Outbox, a: string, b: string, ended = false): Promise<void> {
  outbox.invalidateUser(a)
  outbox.invalidateUser(b)
  // Each person is now offline to the other: said by name, after the invalidation, because the audience rule no longer joins them.
  if (ended) {
    outbox.addTo(b, { t: 'presence', userId: a, online: false })
    outbox.addTo(a, { t: 'presence', userId: b, online: false })
  }
  const [direct] = await tx.select({ id: conversations.id }).from(conversations).where(eq(conversations.directKey, directKey(a, b)))
  if (direct) outbox.add({ t: 'conversation.changed', conversationId: direct.id })
}

/** Accepts a pending request: the status, the friendship and the sender's alert. Call it with the pair locked. */
async function acceptPending(tx: Tx, request: FriendRequestRow, at: Date, outbox: Outbox): Promise<FriendRequestRow> {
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
  await notify(tx, { recipientId: updated.fromId, type: 'friend_accept', actorId: updated.toId, requestId: updated.id }, at, outbox)
  await friendshipChanged(tx, outbox, updated.fromId, updated.toId)
  return updated
}

/** Deletes the alert a request made for its recipient; their tabs get the new unread count (RC.10). */
async function deleteRequestAlert(tx: Tx, requestId: string, outbox: Outbox): Promise<void> {
  const gone = await tx
    .delete(notifications)
    .where(and(eq(notifications.requestId, requestId), eq(notifications.type, 'friend_request')))
    .returning({ recipientId: notifications.recipientId })
  for (const { recipientId } of gone) outbox.alertChanged(recipientId)
}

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

export function createFriendsServer(db: Db, opts: { now?: () => Date; hub?: RouteDeps['hub'] } = {}) {
  const now = () => opts.now?.() ?? new Date()

  /**
   * Right after the commit, with nothing awaited in between: the invalidations, then the events and the `alert.changed` of each
   * person whose alerts changed. Then each of `people` who is connected is announced to their (new) friends as online. Never throws.
   */
  async function flush(outbox: Outbox, people: readonly string[]): Promise<void> {
    await flushOutbox(db, opts, outbox)
    try {
      const hub = opts.hub?.()
      if (hub?.isOnline) for (const id of people) if (hub.isOnline(id)) hub.publish({ t: 'presence', userId: id, online: true })
    } catch (error) {
      console.error(`[realtime] presence failed (${error instanceof Error ? error.name : typeof error})`)
    }
  }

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

  /** The person's friends, newest friendship first, without admin-blocked accounts (the rows stay; unblocking lists them again). */
  const idsOfFriends = async (userId: string, limit?: number): Promise<string[]> => {
    const query = db
      .select({ a: friendships.userA, b: friendships.userB })
      .from(friendships)
      .innerJoin(user, sql`${user.id} = case when ${friendships.userA} = ${userId} then ${friendships.userB} else ${friendships.userA} end`)
      .where(and(or(eq(friendships.userA, userId), eq(friendships.userB, userId)), notBlocked))
      .orderBy(desc(friendships.since), friendships.userA, friendships.userB)
    const rows = await (limit === undefined ? query : query.limit(limit))
    return rows.map((r) => (r.a === userId ? r.b : r.a))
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
      const outbox = new Outbox()
      const sent = await db.transaction(async (tx) => {
        if (!(await lockPair(tx, me.userId, toId))) throw new DataError('not_found', 'Person not found')
        // Also for a blocked person who is already a friend or has a request pending: a repeated Add is 403 by design.
        await refuseBlocked(tx, toId)
        const { friendship, rows } = await loadPair(tx, me.userId, toId)
        if (friendship) {
          const accepted = rows.find((r) => r.status === 'accepted')
          if (accepted) return { request: toFriendRequest(accepted), accepted: false }
          // Friends with no request on record (seed and welcome friendships): the same shape, nothing stored.
          const since = friendship.since.toISOString()
          const id = `friendship:${friendship.userA}:${friendship.userB}`
          return { request: { id, fromId: me.userId, toId, status: 'accepted' as const, createdAt: since, respondedAt: since }, accepted: false }
        }
        const incoming = rows.find((r) => r.status === 'pending' && r.fromId === toId)
        if (incoming) return { request: toFriendRequest(await acceptPending(tx, incoming, at, outbox)), accepted: true }
        const outgoing = rows.find((r) => r.status === 'pending')
        if (outgoing) return { request: toFriendRequest(outgoing), accepted: false }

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
        await notify(tx, { recipientId: toId, type: 'friend_request', actorId: me.userId, requestId: created!.id }, at, outbox)
        return { request: toFriendRequest(created!), accepted: false }
      })
      await flush(outbox, sent.accepted ? [me.userId, toId] : [])
      return sent.request
    },

    /** Cancels the caller's own pending request to `toId` and removes its alert; nothing pending is fine. */
    async cancel(me: SessionUser, toId: string): Promise<void> {
      const at = now()
      const outbox = new Outbox()
      await db.transaction(async (tx) => {
        await lockPair(tx, me.userId, toId)
        const cancelled = await tx
          .update(friendRequests)
          .set({ status: 'cancelled', respondedAt: at })
          .where(and(eq(friendRequests.fromId, me.userId), eq(friendRequests.toId, toId), eq(friendRequests.status, 'pending')))
          .returning({ id: friendRequests.id })
        for (const { id } of cancelled) await deleteRequestAlert(tx, id, outbox)
      })
      await flush(outbox, [])
    },

    /** Recipient only. Accepting again changes nothing (and does not undo a later unfriend). */
    async accept(me: SessionUser, requestId: string): Promise<void> {
      const at = now()
      const outbox = new Outbox()
      const accepted = await db.transaction(async (tx) => {
        const request = await lockIncoming(tx, me, requestId)
        if (request.status === 'accepted') return undefined
        await refuseBlocked(tx, request.fromId)
        return acceptPending(tx, request, at, outbox)
      })
      if (accepted) await flush(outbox, [accepted.fromId, accepted.toId])
    },

    /** Recipient only. Declining a declined or cancelled request changes nothing. */
    async decline(me: SessionUser, requestId: string): Promise<void> {
      const at = now()
      const outbox = new Outbox()
      await db.transaction(async (tx) => {
        const request = await lockIncoming(tx, me, requestId)
        if (request.status === 'accepted') throw new DataError('conflict', 'This request was already accepted')
        if (request.status !== 'pending') return
        await tx.update(friendRequests).set({ status: 'declined', respondedAt: at }).where(eq(friendRequests.id, request.id))
        await deleteRequestAlert(tx, request.id, outbox)
      })
      await flush(outbox, [])
    },

    /** Ends a friendship. Between people who are not friends nothing changes and nothing is published. */
    async unfriend(me: SessionUser, otherId: string): Promise<void> {
      const outbox = new Outbox()
      await db.transaction(async (tx) => {
        await lockPair(tx, me.userId, otherId)
        const ended = await tx.delete(friendships).where(friendshipOf(me.userId, otherId)).returning({ a: friendships.userA })
        if (ended.length > 0) await friendshipChanged(tx, outbox, me.userId, otherId, true)
      })
      await flush(outbox, [])
    },

    /** A person's friends, by name, at most `LIST_MAX`. Admin-blocked accounts are left out (SPEC §6.12); unblocking lists them again. */
    async friendsOf(userId: string): Promise<User[]> {
      await requirePerson(db, userId)
      const rows = await selectPeople(db)
        .where(and(isFriendOf(userId), notBlocked))
        .orderBy(...byName())
        .limit(LIST_MAX)
      return rows.map((r) => toUser(r.u, r.p))
    },

    /** Newest friendship first, at most `LIST_MAX`. */
    async friendIds(userId: string): Promise<string[]> {
      await requirePerson(db, userId)
      return idsOfFriends(userId, LIST_MAX)
    },

    /** Pending requests to the caller, newest first, at most `LIST_MAX`; a blocked sender's are kept but not listed. */
    async incoming(me: SessionUser): Promise<IncomingRequest[]> {
      const rows = await db
        .select({ r: friendRequests, u: user, p: profiles })
        .from(friendRequests)
        .innerJoin(user, eq(user.id, friendRequests.fromId))
        .innerJoin(profiles, eq(profiles.userId, friendRequests.fromId))
        .where(and(eq(friendRequests.toId, me.userId), eq(friendRequests.status, 'pending'), notBlocked))
        .orderBy(desc(friendRequests.createdAt), desc(friendRequests.id))
        .limit(LIST_MAX)
      return rows.map((row) => ({ request: toFriendRequest(row.r), from: toUser(row.u, row.p) }))
    },

    /** Not the caller, not blocked, not a friend, no pending request either way: most mutual friends first, then by name. */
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
        .where(and(ne(user.id, me.userId), not(isFriendOf(me.userId)), not(pending), notBlocked))
        .orderBy(...mutual, ...byName())
        .limit(limit)
      return rows.map((r) => toUser(r.u, r.p))
    },
  }
}
export type FriendsServer = ReturnType<typeof createFriendsServer>
