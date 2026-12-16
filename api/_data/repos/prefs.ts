// Alert preferences (PLAN M2.9, SPEC §6.11). A missing row reads as all on. Server-only; takes an injected Db.
// Also the privacy setting "Show when I'm online" (RC-spec §4 Presence, PLAN RC.7), which lives on the profile.
import { and, eq, isNull, or } from 'drizzle-orm'
import type { PrivacyPrefs } from '../../../shared/chat-api.ts'
import { DataError } from '../../../shared/domain/errors.ts'
import type { AlertPrefs } from '../../../shared/domain/types.ts'
import type { SessionUser } from '../../_auth/session.ts'
import type { Db } from '../../_db/client.ts'
import { type AlertPrefsRow, alertPrefs, conversationMembers, conversations, friendships, profiles } from '../../_db/schema.ts'
import { Outbox, publisherOf } from '../../_realtime/publisher.ts'
import type { RouteDeps } from '../routes/deps.ts'
import { flushOutbox } from './events.ts'

const toAlertPrefs = (userId: string, row?: AlertPrefsRow): AlertPrefs => ({
  userId,
  like: row?.like ?? true,
  comment: row?.comment ?? true,
  friend_request: row?.friendRequest ?? true,
  friend_accept: row?.friendAccept ?? true,
  friend_post: row?.friendPost ?? true,
  mention: row?.mention ?? true,
  listing_saved: row?.listingSaved ?? true,
  listing_reviewed: row?.listingReviewed ?? true,
})

/** `opts.now` matches the other server repositories (PLAN M2.9); preferences have no timestamps. `hub` hears of the online setting. */
export function createPrefsServer(db: Db, opts: { now?: () => Date; hub?: RouteDeps['hub'] } = {}) {
  const get = async (me: SessionUser): Promise<AlertPrefs> => {
    const [row] = await db.select().from(alertPrefs).where(eq(alertPrefs.userId, me.userId))
    return toAlertPrefs(me.userId, row)
  }

  const getPrivacy = async (me: SessionUser): Promise<PrivacyPrefs> => {
    const [row] = await db.select({ showOnline: profiles.showOnline }).from(profiles).where(eq(profiles.userId, me.userId))
    if (!row) throw new DataError('unauthenticated', 'Sign in first')
    return { showOnline: row.showOnline }
  }

  return {
    get,

    getPrivacy,

    /**
     * Sets "Show when I'm online" (`profiles.show_online`). A change makes the hub forget what it cached about the person (before
     * any event, `Outbox.flush`), tells the members of their direct conversations to refetch (the dot in the list), and, when the
     * person is connected and turned it on, announces them online. Turning it off tells each friend, by name and after the
     * invalidation, that the person is offline: the hub's own rule (presence goes only when the person shows it) would now send it
     * to nobody, and whether it was cached before the change must not matter. Setting the value it already has changes nothing and
     * publishes nothing.
     */
    async setPrivacy(me: SessionUser, showOnline: boolean): Promise<PrivacyPrefs> {
      const outbox = new Outbox()
      const changed = await db.transaction(async (tx) => {
        const [row] = await tx.select({ v: profiles.showOnline }).from(profiles).where(eq(profiles.userId, me.userId)).for('no key update')
        if (!row) throw new DataError('unauthenticated', 'Sign in first')
        if (row.v === showOnline) return false
        await tx.update(profiles).set({ showOnline }).where(eq(profiles.userId, me.userId))
        outbox.invalidateUser(me.userId)
        const direct = await tx
          .select({ id: conversations.id })
          .from(conversations)
          .innerJoin(conversationMembers, eq(conversationMembers.conversationId, conversations.id))
          .where(and(eq(conversations.kind, 'direct'), eq(conversationMembers.userId, me.userId), isNull(conversationMembers.leftAt)))
        for (const { id } of direct) outbox.add({ t: 'conversation.changed', conversationId: id })
        if (!showOnline) {
          const rows = await tx.select().from(friendships).where(or(eq(friendships.userA, me.userId), eq(friendships.userB, me.userId)))
          for (const f of rows) outbox.addTo(f.userA === me.userId ? f.userB : f.userA, { t: 'presence', userId: me.userId, online: false })
        }
        return true
      })
      if (changed) {
        const hub = publisherOf(opts)
        await flushOutbox(db, opts, outbox)
        if (showOnline && opts.hub?.()?.isOnline?.(me.userId)) hub.publish({ t: 'presence', userId: me.userId, online: true })
      }
      return { showOnline }
    },

    /** Changes only the keys given, in one upsert, so two toggles at once don't undo each other. */
    async update(me: SessionUser, patch: Partial<Omit<AlertPrefs, 'userId'>>): Promise<AlertPrefs> {
      const set = {
        ...(patch.like !== undefined ? { like: patch.like } : {}),
        ...(patch.comment !== undefined ? { comment: patch.comment } : {}),
        ...(patch.friend_request !== undefined ? { friendRequest: patch.friend_request } : {}),
        ...(patch.friend_accept !== undefined ? { friendAccept: patch.friend_accept } : {}),
        ...(patch.friend_post !== undefined ? { friendPost: patch.friend_post } : {}),
        ...(patch.mention !== undefined ? { mention: patch.mention } : {}),
        ...(patch.listing_saved !== undefined ? { listingSaved: patch.listing_saved } : {}),
        ...(patch.listing_reviewed !== undefined ? { listingReviewed: patch.listing_reviewed } : {}),
      }
      if (Object.keys(set).length === 0) return get(me)
      const [row] = await db
        .insert(alertPrefs)
        .values({ userId: me.userId, ...set })
        .onConflictDoUpdate({ target: alertPrefs.userId, set })
        .returning()
      return toAlertPrefs(me.userId, row)
    },
  }
}
export type PrefsServer = ReturnType<typeof createPrefsServer>
