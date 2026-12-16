// Alerts caused by posts, comments and likes (PLAN M2.8, SPEC §6.10). Every function takes the caller's transaction, so
// an alert is written, grouped or retracted in the same transaction as the change that caused it. Server-only.
import { and, count, eq, inArray, isNull, or, sql } from 'drizzle-orm'
import { DataError } from '../../../shared/domain/errors.ts'
import { newId } from '../../../shared/domain/ids.ts'
import type { NotificationType } from '../../../shared/domain/types.ts'
import { addActor, groupKeyFor, removeActor } from '../../../shared/rules/notifications.ts'
import type { Db, DbOrTx, Tx } from '../../_db/client.ts'
import { toNotification } from '../../_db/mappers.ts'
import { alertPrefs, friendships, notifications } from '../../_db/schema.ts'
import { type Outbox, type Publisher, publisherOf } from '../../_realtime/publisher.ts'

/**
 * Per-person creation limits: at most `max` new rows in any `windowMin` minutes. Posts and comments are SPEC §6.4.4;
 * the friend-request limit is the orchestrator's call (PLAN Notes, M2.9), which the owner may override.
 */
export const RATE = {
  posts: { max: 10, windowMin: 10 },
  comments: { max: 30, windowMin: 10 },
  friendRequests: { max: 20, windowMin: 10 },
  /** Chat messages (RC-spec Constraints): 60 a minute per person; a retry of a stored `clientId` is not counted. */
  messages: { max: 60, windowMin: 1 },
} as const

const PREF_COLUMN = {
  like: alertPrefs.like,
  comment: alertPrefs.comment,
  friend_request: alertPrefs.friendRequest,
  friend_accept: alertPrefs.friendAccept,
  friend_post: alertPrefs.friendPost,
  mention: alertPrefs.mention,
  listing_saved: alertPrefs.listingSaved,
  listing_reviewed: alertPrefs.listingReviewed,
} as const satisfies Record<NotificationType, unknown>

export interface NotifyEvent {
  recipientId: string
  type: NotificationType
  actorId: string
  postId?: string
  /** A `mention` in a comment: the comment. */
  commentId?: string
  /** A `mention` in a chat message: the conversation and the message (RC-spec §6). */
  conversationId?: string
  messageId?: string
  requestId?: string
}

/** How many alerts the person has not read: a group counts once (SPEC §6.10). */
export async function unreadAlerts(db: DbOrTx, userId: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(notifications)
    .where(and(eq(notifications.recipientId, userId), isNull(notifications.readAt)))
  return row?.n ?? 0
}

/** The unread count of each person, in one grouped query. A person with none is missing from the map (read as 0). */
export async function unreadAlertCounts(db: DbOrTx, userIds: readonly string[]): Promise<Map<string, number>> {
  if (userIds.length === 0) return new Map()
  const rows = await db
    .select({ id: notifications.recipientId, n: count() })
    .from(notifications)
    .where(and(inArray(notifications.recipientId, [...userIds]), isNull(notifications.readAt)))
    .groupBy(notifications.recipientId)
  return new Map(rows.map((r) => [r.id, r.n]))
}

/**
 * Sends what a write collected in its `Outbox` (RC.10): call it right after the commit, with nothing awaited in between, so the
 * invalidations run before the first `await`. Each `alert.changed` carries the person's unread count read after the commit. A
 * missing hub is a no-op, and a failing step is logged by name (`Outbox.flush`); it never throws.
 */
export function flushOutbox(db: Db, opts: { hub?: () => Publisher }, outbox: Outbox): Promise<void> {
  return outbox.flush(publisherOf(opts), (ids) => unreadAlertCounts(db, ids))
}

/** A missing preferences row reads as all on. */
async function wantsAlert(tx: Tx, recipientId: string, type: NotificationType): Promise<boolean> {
  const [row] = await tx.select({ on: PREF_COLUMN[type] }).from(alertPrefs).where(eq(alertPrefs.userId, recipientId))
  return row ? row.on : true
}

const unreadGroup = (recipientId: string, groupKey: string) =>
  and(eq(notifications.recipientId, recipientId), eq(notifications.groupKey, groupKey), isNull(notifications.readAt))

/**
 * Creates the alert for `e`, unless it is the person's own action or they turned that type off. Like and comment alerts
 * join the recipient's unread group for the post (`addActor`: newest actor first, moved to the top); every other type
 * inserts a new row. Two writers racing to create the same group meet at the unique unread-group index: the loser's
 * insert does nothing, and it joins the winner's row on the next pass. Answers whether the person got (or joined) an alert.
 * With an `outbox` the recipient gets `alert.changed` after the commit (RC.10), also when they only joined a group: the list changed.
 */
export async function notify(tx: Tx, e: NotifyEvent, now: Date, outbox?: Outbox): Promise<boolean> {
  const sent = await notifyRow(tx, e, now)
  if (sent) outbox?.alertChanged(e.recipientId)
  return sent
}

async function notifyRow(tx: Tx, e: NotifyEvent, now: Date): Promise<boolean> {
  if (e.recipientId === e.actorId) return false
  if (!(await wantsAlert(tx, e.recipientId, e.type))) return false

  const groupKey = groupKeyFor(e.type, e.postId)
  const fresh = {
    id: newId(),
    recipientId: e.recipientId,
    type: e.type,
    actorIds: [e.actorId],
    postId: e.postId ?? null,
    requestId: e.requestId ?? null,
    commentId: e.commentId ?? null,
    conversationId: e.conversationId ?? null,
    messageId: e.messageId ?? null,
    groupKey: groupKey ?? null,
    createdAt: now,
    updatedAt: now,
  }
  if (!groupKey) {
    await tx.insert(notifications).values(fresh)
    return true
  }

  for (let attempt = 0; attempt < 3; attempt++) {
    const [row] = await tx.select().from(notifications).where(unreadGroup(e.recipientId, groupKey)).for('update')
    if (row) {
      const next = addActor(toNotification(row), e.actorId, now.toISOString())
      await tx.update(notifications).set({ actorIds: next.actorIds, updatedAt: now }).where(eq(notifications.id, row.id))
      return true
    }
    const inserted = await tx
      .insert(notifications)
      .values(fresh)
      // Only the unread-group index (its columns and predicate, schema.ts); any other unique violation is an error.
      .onConflictDoNothing({
        target: [notifications.recipientId, notifications.groupKey],
        where: sql`${notifications.readAt} is null and ${notifications.groupKey} is not null`,
      })
      .returning({ id: notifications.id })
    if (inserted.length > 0) return true
  }
  throw new DataError('conflict', 'Please try again')
}

/**
 * Takes `actorId` out of the recipient's unread like, comment or listing-save group for the post (an unlike, a deleted comment,
 * an unsave) and deletes the group when nobody is left. A group the recipient already read is left alone. A `listing_reviewed`
 * alert is not grouped: its unread rows for that person and post are deleted (a rating removed, or new review text that replaces them).
 */
export async function retract(
  tx: Tx,
  e: { recipientId: string; type: 'like' | 'comment' | 'listing_saved' | 'listing_reviewed'; postId: string; actorId: string },
  outbox?: Outbox,
): Promise<void> {
  if (e.type === 'listing_reviewed') {
    const gone = await tx
      .delete(notifications)
      .where(
        and(
          eq(notifications.recipientId, e.recipientId),
          eq(notifications.type, 'listing_reviewed'),
          eq(notifications.postId, e.postId),
          isNull(notifications.readAt),
          sql`${e.actorId} = any(${notifications.actorIds})`,
        ),
      )
      .returning({ id: notifications.id })
    if (gone.length > 0) outbox?.alertChanged(e.recipientId)
    return
  }
  const groupKey = groupKeyFor(e.type, e.postId)
  if (!groupKey) return
  const [row] = await tx.select().from(notifications).where(unreadGroup(e.recipientId, groupKey)).for('update')
  if (!row) return
  const next = removeActor(toNotification(row), e.actorId)
  if (next === null) await tx.delete(notifications).where(eq(notifications.id, row.id))
  else if (next.actorIds.length !== row.actorIds.length) {
    await tx.update(notifications).set({ actorIds: next.actorIds }).where(eq(notifications.id, row.id))
  } else return
  outbox?.alertChanged(e.recipientId)
}

/** A `friend_post` alert to each friend of `authorId` whose preference is on: one query for the friends, one for the insert. */
export async function notifyFriendsOfPost(tx: Tx, authorId: string, postId: string, now: Date, outbox?: Outbox): Promise<number> {
  const pairs = await tx
    .select({ a: friendships.userA, b: friendships.userB })
    .from(friendships)
    .where(or(eq(friendships.userA, authorId), eq(friendships.userB, authorId)))
  const friendIds = pairs.map((p) => (p.a === authorId ? p.b : p.a))
  if (friendIds.length === 0) return 0
  const off = await tx
    .select({ id: alertPrefs.userId })
    .from(alertPrefs)
    .where(and(inArray(alertPrefs.userId, friendIds), eq(alertPrefs.friendPost, false)))
  const silenced = new Set(off.map((r) => r.id))
  const recipients = friendIds.filter((id) => !silenced.has(id))
  if (recipients.length === 0) return 0
  await tx.insert(notifications).values(
    recipients.map((recipientId) => ({
      id: newId(),
      recipientId,
      type: 'friend_post',
      actorIds: [authorId],
      postId,
      createdAt: now,
      updatedAt: now,
    })),
  )
  for (const id of recipients) outbox?.alertChanged(id)
  return recipients.length
}
