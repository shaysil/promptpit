// The caller's alerts (PLAN M2.9, SPEC §6.10). `events.ts` creates them; here they are read and marked. A group is one
// row, so it counts once. Server-only; takes an injected Db.
import { and, count, desc, eq, isNull } from 'drizzle-orm'
import { DataError } from '../../../shared/domain/errors.ts'
import type { Notification } from '../../../shared/domain/types.ts'
import type { SessionUser } from '../../_auth/session.ts'
import type { Db } from '../../_db/client.ts'
import { toNotification } from '../../_db/mappers.ts'
import { notifications } from '../../_db/schema.ts'

export function createNotificationsServer(db: Db, opts: { now?: () => Date } = {}) {
  const now = () => opts.now?.() ?? new Date()
  const mine = (me: SessionUser) => eq(notifications.recipientId, me.userId)
  const unread = (me: SessionUser) => and(mine(me), isNull(notifications.readAt))

  return {
    /** Newest activity first. */
    async list(me: SessionUser, limit: number): Promise<Notification[]> {
      const rows = await db
        .select()
        .from(notifications)
        .where(mine(me))
        .orderBy(desc(notifications.updatedAt), desc(notifications.id))
        .limit(limit)
      return rows.map(toNotification)
    },

    async unreadCount(me: SessionUser): Promise<number> {
      const [row] = await db.select({ n: count() }).from(notifications).where(unread(me))
      return row?.n ?? 0
    },

    /** Somebody else's alert is `not_found`. The first read time is kept, and the alert keeps its place in the list. */
    async markRead(me: SessionUser, id: string): Promise<void> {
      const [row] = await db
        .select({ id: notifications.id })
        .from(notifications)
        .where(and(eq(notifications.id, id), mine(me)))
      if (!row) throw new DataError('not_found', 'Alert not found')
      await db
        .update(notifications)
        .set({ readAt: now() })
        .where(and(eq(notifications.id, id), unread(me)))
    },

    async markAllRead(me: SessionUser): Promise<void> {
      await db.update(notifications).set({ readAt: now() }).where(unread(me))
    },
  }
}
export type NotificationsServer = ReturnType<typeof createNotificationsServer>
