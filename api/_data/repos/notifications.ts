// The caller's alerts (PLAN M2.9, SPEC §6.10). `events.ts` creates them; here they are read and marked. A group is one
// row, so it counts once. Server-only; takes an injected Db.
import { and, desc, eq, isNull, sql } from 'drizzle-orm'
import type { NotificationWire } from '../../../shared/data-api.ts'
import { DataError } from '../../../shared/domain/errors.ts'
import type { FriendRequest, Stars } from '../../../shared/domain/types.ts'
import { cutQuote } from '../../../shared/rules/mentions.ts'
import { isReaction, type Reaction } from '../../../shared/rules/reactions.ts'
import type { SessionUser } from '../../_auth/session.ts'
import type { Db } from '../../_db/client.ts'
import { toNotification } from '../../_db/mappers.ts'
import { comments, conversations, friendRequests, likes, listingRatings, notifications } from '../../_db/schema.ts'
import { Outbox } from '../../_realtime/publisher.ts'
import type { RouteDeps } from '../routes/deps.ts'
import { flushOutbox, unreadAlerts } from './events.ts'

/**
 * Characters of a comment that a comment alert quotes (SPEC §7.4); also what the direction rule reads (§9). The quote is
 * the stored text (`<@USER_ID>` tokens included); `cutQuote` drops half a token the cut leaves at its end.
 */
const QUOTE_LENGTH = 200

/**
 * The newest comment, by one of the alert's people, between the alert's start and its latest activity: a read alert
 * keeps its own quote when a newer comment starts the next one, and that one never quotes an older comment.
 */
const quote = sql<string | null>`case when ${notifications.type} = 'comment' then (
  select left(${comments.body}, ${sql.raw(String(QUOTE_LENGTH))}) from ${comments}
  where ${comments.postId} = ${notifications.postId}
    and ${comments.authorId} = any(${notifications.actorIds})
    and ${comments.createdAt} >= ${notifications.createdAt}
    and ${comments.createdAt} <= ${notifications.updatedAt}
  order by ${comments.createdAt} desc, ${comments.id} desc
  limit 1
) when ${notifications.type} = 'listing_reviewed' then (
  select split_part(replace(${listingRatings.review}, chr(13), ''), chr(10), 1) from ${listingRatings}
  where ${listingRatings.postId} = ${notifications.postId} and ${listingRatings.userId} = ${notifications.actorIds}[1]
) end`

/** The stars of the rating a `listing_reviewed` alert is about, read when the list is built (a stars-only change shows at once). */
const stars = sql<number | null>`case when ${notifications.type} = 'listing_reviewed' then (
  select ${listingRatings.stars} from ${listingRatings}
  where ${listingRatings.postId} = ${notifications.postId} and ${listingRatings.userId} = ${notifications.actorIds}[1]
) end`

/**
 * A `like` alert's reaction: the one reaction every actor who still has a like row used, `'mixed'` when they differ (read when the
 * list is built, so a changed reaction shows without a new alert; an actor who un-reacted is no longer counted). Null for the other
 * types and when no actor has a row. A value of `like` is a plain like, which `alertReaction` leaves out.
 */
const reaction = sql<string | null>`case when ${notifications.type} = 'like' then (
  select case when count(distinct ${likes.reaction}) = 0 then null when count(distinct ${likes.reaction}) = 1 then min(${likes.reaction}) else 'mixed' end
  from ${likes}
  where ${likes.postId} = ${notifications.postId} and ${likes.userId} = any(${notifications.actorIds})
) end`

/** The wire field for a like alert: absent for a plain like (every actor used `like`), no data, or another alert type. */
function alertReaction(value: string | null): { reaction?: Reaction | 'mixed' } {
  if (value === 'mixed') return { reaction: 'mixed' }
  return isReaction(value) && value !== 'like' ? { reaction: value } : {}
}

export function createNotificationsServer(db: Db, opts: { now?: () => Date; hub?: RouteDeps['hub'] } = {}) {
  const now = () => opts.now?.() ?? new Date()
  const mine = (me: SessionUser) => eq(notifications.recipientId, me.userId)
  const unread = (me: SessionUser) => and(mine(me), isNull(notifications.readAt))
  /** Right after the update: when it read something, the person's tabs learn the new unread count. */
  const changed = async (me: SessionUser, rows: number): Promise<void> => {
    if (rows === 0) return
    const outbox = new Outbox()
    outbox.alertChanged(me.userId)
    await flushOutbox(db, opts, outbox)
  }

  return {
    /**
     * Newest activity first, with a friend alert's request status, a comment alert's quote and a chat mention's group name (one query).
     * The name is the group's current name; a direct conversation has none.
     */
    async list(me: SessionUser, limit: number): Promise<NotificationWire[]> {
      const rows = await db
        .select({ n: notifications, requestStatus: friendRequests.status, quote, stars, reaction, conversationName: conversations.name })
        .from(notifications)
        .leftJoin(friendRequests, eq(friendRequests.id, notifications.requestId))
        .leftJoin(conversations, eq(conversations.id, notifications.conversationId))
        .where(mine(me))
        .orderBy(desc(notifications.updatedAt), desc(notifications.id))
        .limit(limit)
      return rows.map((row) => {
        const text = row.quote ? cutQuote(row.quote, QUOTE_LENGTH) : ''
        return {
          ...toNotification(row.n),
          ...(row.requestStatus ? { requestStatus: row.requestStatus as FriendRequest['status'] } : {}),
          ...(text ? { quote: text } : {}),
          ...(row.stars ? { stars: row.stars as Stars } : {}),
          ...alertReaction(row.reaction),
          ...(row.conversationName ? { conversationName: row.conversationName } : {}),
        }
      })
    },

    async unreadCount(me: SessionUser): Promise<number> {
      return unreadAlerts(db, me.userId)
    },

    /**
     * Somebody else's alert is `not_found`. The first read time is kept, and the alert keeps its place in the list. When it was
     * unread, the person's other tabs get `alert.changed` (RC.10).
     */
    async markRead(me: SessionUser, id: string): Promise<void> {
      const [row] = await db
        .select({ id: notifications.id })
        .from(notifications)
        .where(and(eq(notifications.id, id), mine(me)))
      if (!row) throw new DataError('not_found', 'Alert not found')
      const read = await db
        .update(notifications)
        .set({ readAt: now() })
        .where(and(eq(notifications.id, id), unread(me)))
        .returning({ id: notifications.id })
      await changed(me, read.length)
    },

    async markAllRead(me: SessionUser): Promise<void> {
      const read = await db.update(notifications).set({ readAt: now() }).where(unread(me)).returning({ id: notifications.id })
      await changed(me, read.length)
    },
  }
}
export type NotificationsServer = ReturnType<typeof createNotificationsServer>
