// Groups on the server (RC-spec §5, §6; PLAN RC.7): creating, renaming, adding, removing and leaving, and muting. Like chat.ts,
// every function answers `not_found` for a conversation the caller has no membership period in, and nobody gets special rights
// here (no role is read except the group's own `owner`). A write runs in one transaction and hands what happened to an `Outbox`;
// `flush` runs right after the commit with nothing awaited in between, so the hub drops its cached member list (and publishes) before
// anything else can use it, and a rollback publishes nothing. Server-only.
//
// Times: a write takes its person lock (`lockPerson`), then the conversation row, and only then one JS `now`, which stamps the
// `joined_at` / `left_at` of the row and the `created_at` of the system line it writes. So "Omar added Maya" is visible to Maya
// (a message exactly at `joinedAt` is) and "Maya left" / "Omar removed Maya" is not (a message exactly at `leftAt` is not):
// `visibleIn` in shared/rules/chat.ts is the rule, `visibleToSql` in chat.ts its SQL.
import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm'
import type { ConversationWire, MessageWire, NewGroupInput } from '../../../shared/chat-api.ts'
import { DataError } from '../../../shared/domain/errors.ts'
import { newId } from '../../../shared/domain/ids.ts'
import type { ID } from '../../../shared/domain/types.ts'
import { canAddMember, countsTowardLimit, nextOwner, type ChatSystem } from '../../../shared/rules/chat.ts'
import type { SessionUser } from '../../_auth/session.ts'
import type { BlobStore } from '../../_lib/blob-store.ts'
import type { Db, DbOrTx, Tx } from '../../_db/client.ts'
import { conversationMembers, conversations, friendships, media, mentions, messageImages, messages, notifications } from '../../_db/schema.ts'
import { Outbox } from '../../_realtime/publisher.ts'
import { flushOutbox } from './events.ts'
import type { RouteDeps } from '../routes/deps.ts'
import { areFriends, bannedAmong, createChatServer, currentOwner, notAMember } from './chat.ts'
import { lockPerson } from './locks.ts'
import { deleteMediaObjects } from './media.ts'

const iso = (d: Date) => d.toISOString()
const latest = (a: Date, b: Date) => (a.getTime() >= b.getTime() ? a : b)

interface Opts {
  now?: () => Date
  hub?: RouteDeps['hub']
  /** The blob store (a thunk, read only when a conversation with images is deleted). */
  blobs?: () => BlobStore | undefined
}

/**
 * Deletes a conversation with everything that points at it without a foreign key: the mention rows of its messages
 * (`mentions.source_id` has none) and the media rows of its message images. Messages, seats, message-image rows and mention
 * alerts go with the conversation row (cascades; the people who had an unread one get `alert.changed` through `outbox`). Returns the
 * media ids, so the caller can delete the objects after the commit.
 */
export async function deleteConversation(tx: DbOrTx, conversationId: ID, outbox?: Outbox): Promise<string[]> {
  const ids = (
    await tx
      .select({ id: messageImages.mediaId })
      .from(messageImages)
      .innerJoin(messages, eq(messages.id, messageImages.messageId))
      .where(eq(messages.conversationId, conversationId))
  ).map((r) => r.id)
  await tx
    .delete(mentions)
    .where(and(eq(mentions.sourceType, 'message'), inArray(mentions.sourceId, tx.select({ id: messages.id }).from(messages).where(eq(messages.conversationId, conversationId)))))
  if (ids.length > 0) await tx.delete(media).where(inArray(media.id, ids))
  // The alerts about this conversation's messages go with it (foreign key): their unread recipients get a new count.
  const alerted = await tx
    .select({ id: notifications.recipientId })
    .from(notifications)
    .where(and(eq(notifications.conversationId, conversationId), isNull(notifications.readAt)))
  for (const { id } of alerted) outbox?.alertChanged(id)
  await tx.delete(conversations).where(eq(conversations.id, conversationId))
  return ids
}

/**
 * After people were deleted (their seats cascaded away): for each of these conversations, deletes it when nobody is in it any more,
 * and gives a group with no active owner to `nextOwner`. Used by `unseed`, which deletes whole people. Returns the media ids of the
 * conversations it deleted (the caller deletes the objects, or leaves them to `npm run media:orphans`).
 */
export async function repairConversations(tx: Tx, conversationIds: readonly ID[]): Promise<string[]> {
  const mediaIds: string[] = []
  for (const id of [...new Set(conversationIds)].sort()) {
    const [conv] = await tx.select().from(conversations).where(eq(conversations.id, id)).for('no key update')
    if (!conv) continue
    const rows = await tx.select().from(conversationMembers).where(eq(conversationMembers.conversationId, id))
    const active = rows.filter((r) => r.leftAt === null)
    if (active.length === 0) {
      mediaIds.push(...(await deleteConversation(tx, id)))
      continue
    }
    if (conv.kind !== 'group') continue
    const owner = currentOwner(rows, await bannedAmong(tx, active.map((r) => r.userId)))
    if (owner && owner.role !== 'owner') await tx.update(conversationMembers).set({ role: 'owner' }).where(eq(conversationMembers.id, owner.id))
  }
  return mediaIds
}

export function createGroupsServer(db: Db, opts: Opts = {}) {
  const now = () => opts.now?.() ?? new Date()
  /** After the commit, with nothing awaited in between. Never throws. */
  const flush = (outbox: Outbox) => flushOutbox(db, opts, outbox)
  const chat = () => createChatServer(db, { ...(opts.now ? { now: opts.now } : {}), ...(opts.hub ? { hub: opts.hub } : {}) })

  /**
   * A system line, stamped `at`, queued as `message.new`. The conversation's last activity moves to it. It has no author, a
   * `clientId` of its own id and no content (`messages_system_has_no_content`).
   */
  async function systemLine(tx: Tx, outbox: Outbox, conversationId: ID, system: ChatSystem, at: Date): Promise<void> {
    const id = newId()
    await tx.insert(messages).values({ id, conversationId, authorId: null, clientId: id, system, createdAt: at, isSeed: false })
    await tx
      .update(conversations)
      .set({ lastMessageAt: sql`greatest(coalesce(${conversations.lastMessageAt}, ${at}), ${at})` })
      .where(eq(conversations.id, conversationId))
    const message: MessageWire = { id, conversationId, clientId: id, images: [], system, createdAt: iso(at) }
    outbox.add({ t: 'message.new', message })
  }

  /**
   * Locks the person, then the conversation row (a person before a conversation, always, so two writers cannot deadlock), and
   * reads every seat. `not_found` when the caller never had one. `active` is the caller's seat now, if any.
   */
  async function open(tx: Tx, me: ID, conversationId: ID) {
    await lockPerson(tx, me)
    const [conv] = await tx.select().from(conversations).where(eq(conversations.id, conversationId)).for('no key update')
    if (!conv) throw new DataError('not_found', 'Conversation not found')
    const rows = await tx.select().from(conversationMembers).where(eq(conversationMembers.conversationId, conversationId))
    if (!rows.some((r) => r.userId === me)) throw new DataError('not_found', 'Conversation not found')
    let seats = rows
    // A group with no active owner (an owner's account was deleted, which cascaded their seat away) gets one written down now, so
    // a later block of the new owner cannot move the group again. Readers derive the same person (`currentOwner`).
    const live = rows.filter((r) => r.leftAt === null)
    if (conv.kind === 'group' && live.length > 0 && !live.some((r) => r.role === 'owner')) {
      const owner = currentOwner(rows, await bannedAmong(tx, live.map((r) => r.userId)))
      if (owner) {
        await tx.update(conversationMembers).set({ role: 'owner' }).where(eq(conversationMembers.id, owner.id))
        seats = rows.map((r) => (r.id === owner.id ? { ...r, role: 'owner' } : r))
      }
    }
    return { conv, rows: seats, active: seats.filter((r) => r.leftAt === null), mine: seats.find((r) => r.userId === me && r.leftAt === null) }
  }

  const needGroup = (kind: string) => {
    if (kind !== 'group') throw new DataError('invalid', 'This is not a group')
  }

  return {
    /** `POST conversations`: the caller owns a new group of themself and their friends. */
    async create(me: SessionUser, input: NewGroupInput): Promise<ConversationWire> {
      const outbox = new Outbox()
      const id = await db.transaction(async (tx) => {
        await lockPerson(tx, me.userId)
        const at = now()
        if (input.memberIds.includes(me.userId)) throw new DataError('invalid', 'You are already in the group')
        const friendRows = await tx
          .select()
          .from(friendships)
          .where(
            or(
              and(eq(friendships.userA, me.userId), inArray(friendships.userB, input.memberIds)),
              and(eq(friendships.userB, me.userId), inArray(friendships.userA, input.memberIds)),
            ),
          )
        const friends = new Set(friendRows.map((f) => (f.userA === me.userId ? f.userB : f.userA)))
        const banned = await bannedAmong(tx, input.memberIds)
        for (const other of input.memberIds) {
          if (!friends.has(other)) throw new DataError('forbidden', 'You can only add your friends', 'not_friends')
          if (banned.has(other)) throw new DataError('forbidden', 'You cannot add this person', 'blocked')
        }
        const conversationId = newId()
        await tx.insert(conversations).values({ id: conversationId, kind: 'group', name: input.name, createdBy: me.userId, createdAt: at, lastMessageAt: at, isSeed: false })
        await tx.insert(conversationMembers).values(
          [me.userId, ...input.memberIds].map((userId, i) => ({
            id: newId(),
            conversationId,
            userId,
            role: i === 0 ? 'owner' : 'member',
            joinedAt: at,
            isSeed: false,
          })),
        )
        await systemLine(tx, outbox, conversationId, { kind: 'created', actorId: me.userId }, at)
        outbox.invalidate(conversationId)
        outbox.add({ t: 'conversation.changed', conversationId })
        return conversationId
      })
      await flush(outbox)
      return chat().get(me, id)
    },

    /** `PATCH conversations/:id`: the owner renames the group. The same name changes nothing. */
    async rename(me: SessionUser, conversationId: ID, name: string): Promise<ConversationWire> {
      const outbox = new Outbox()
      const changed = await db.transaction(async (tx) => {
        const { conv, rows, active, mine } = await open(tx, me.userId, conversationId)
        needGroup(conv.kind)
        if (!mine) throw notAMember()
        if (currentOwner(rows, await bannedAmong(tx, active.map((r) => r.userId)))?.userId !== me.userId) {
          throw new DataError('forbidden', 'Only the owner can rename the group')
        }
        if (conv.name === name) return false
        const at = now()
        await tx.update(conversations).set({ name }).where(eq(conversations.id, conversationId))
        await systemLine(tx, outbox, conversationId, { kind: 'renamed', actorId: me.userId, name }, at)
        outbox.add({ t: 'conversation.changed', conversationId })
        return true
      })
      if (changed) await flush(outbox)
      return chat().get(me, conversationId)
    },

    /** `POST conversations/:id/members`: a member adds one of their OWN friends. A person who left before gets a new seat. */
    async addMember(me: SessionUser, conversationId: ID, userId: ID): Promise<ConversationWire> {
      const outbox = new Outbox()
      await db.transaction(async (tx) => {
        const { conv, active, mine } = await open(tx, me.userId, conversationId)
        needGroup(conv.kind)
        if (!mine) throw notAMember()
        const at = now()
        const banned = await bannedAmong(tx, [...active.map((r) => r.userId), userId])
        const refusal = canAddMember({
          actorFriendIds: userId !== me.userId && (await areFriends(tx, me.userId, userId)) ? [userId] : [],
          activeCount: active.filter((r) => countsTowardLimit({ leftAt: null, blocked: banned.has(r.userId) })).length,
          targetId: userId,
          targetActive: active.some((r) => r.userId === userId),
          targetBlocked: banned.has(userId),
        })
        if (refusal === 'not_friends') throw new DataError('forbidden', 'You can only add your friends', 'not_friends')
        if (refusal === 'blocked') throw new DataError('forbidden', 'You cannot add this person', 'blocked')
        if (refusal === 'already_member') throw new DataError('conflict', 'This person is already in the group', 'already_member')
        if (refusal === 'group_full') throw new DataError('conflict', 'The group is full', 'group_full')
        await tx.insert(conversationMembers).values({ id: newId(), conversationId, userId, role: 'member', joinedAt: at, isSeed: false })
        await systemLine(tx, outbox, conversationId, { kind: 'added', actorId: me.userId, targetIds: [userId] }, at)
        outbox.invalidate(conversationId)
        outbox.add({ t: 'conversation.changed', conversationId })
      })
      await flush(outbox)
      return chat().get(me, conversationId)
    },

    /**
     * `DELETE conversations/:id/members/:userId`: the owner removes a member, or a member leaves (their own id). The seat gets its
     * `left_at`; the owner leaving hands the group to `nextOwner`; the last person leaving deletes the conversation, its messages,
     * its images' media rows and mention rows, and (after the commit, a failure only logged) the objects.
     */
    async removeMember(me: SessionUser, conversationId: ID, userId: ID): Promise<void> {
      const outbox = new Outbox()
      const gone = await db.transaction(async (tx) => {
        const { conv, rows, active, mine } = await open(tx, me.userId, conversationId)
        needGroup(conv.kind)
        if (!mine) throw notAMember()
        const banned = await bannedAmong(tx, active.map((r) => r.userId))
        const owner = currentOwner(rows, banned)
        const leaving = userId === me.userId
        if (!leaving && owner?.userId !== me.userId) throw new DataError('forbidden', 'Only the owner can remove members')
        const seat = active.find((r) => r.userId === userId)
        if (!seat) throw new DataError('not_found', 'Member not found')
        const at = latest(now(), seat.joinedAt)
        const remaining = active.filter((r) => r.id !== seat.id)

        outbox.invalidate(conversationId)
        // The person who left or was removed hears of it by name, after the invalidation: their other tabs refresh. They get nothing else.
        outbox.addTo(seat.userId, { t: 'conversation.changed', conversationId })
        if (remaining.length === 0) return deleteConversation(tx, conversationId, outbox)

        await tx.update(conversationMembers).set({ leftAt: at }).where(eq(conversationMembers.id, seat.id))
        if (owner?.id === seat.id) {
          const next = nextOwner(remaining.map((r) => ({ id: r.id, joinedAt: iso(r.joinedAt), leftAt: null, blocked: banned.has(r.userId) })))
          if (next) await tx.update(conversationMembers).set({ role: 'owner' }).where(eq(conversationMembers.id, next.id))
        }
        await systemLine(
          tx,
          outbox,
          conversationId,
          leaving ? { kind: 'left', actorId: me.userId } : { kind: 'removed', actorId: me.userId, targetIds: [userId] },
          at,
        )
        outbox.add({ t: 'conversation.changed', conversationId })
        return [] as string[]
      })
      await flush(outbox)
      await deleteMediaObjects(opts.blobs ?? (() => undefined), gone)
    },

    /** `PUT` and `DELETE conversations/:id/mute`: the caller's own seat. Setting what is set changes nothing and publishes nothing. */
    async setMuted(me: SessionUser, conversationId: ID, muted: boolean): Promise<void> {
      const outbox = new Outbox()
      const changed = await db.transaction(async (tx) => {
        const seats = await tx
          .select()
          .from(conversationMembers)
          .where(and(eq(conversationMembers.conversationId, conversationId), eq(conversationMembers.userId, me.userId)))
        if (seats.length === 0) throw new DataError('not_found', 'Conversation not found')
        const seat = seats.find((r) => r.leftAt === null)
        if (!seat) throw notAMember()
        const moved = await tx
          .update(conversationMembers)
          .set({ muted })
          .where(and(eq(conversationMembers.id, seat.id), sql`${conversationMembers.muted} is distinct from ${muted}`))
          .returning({ id: conversationMembers.id })
        if (moved.length === 0) return false
        // Only the caller's own tabs: nobody else sees whether a conversation is muted.
        outbox.addTo(me.userId, { t: 'conversation.changed', conversationId })
        return true
      })
      if (changed) await flush(outbox)
    },
  }
}
export type GroupsServer = ReturnType<typeof createGroupsServer>
