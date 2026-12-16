// Conversations and messages on the server (RC-spec "HTTP routes", PLAN RC.6). Every function takes the caller's session and
// answers `not_found` for a conversation or message the caller has no membership period in, so nobody learns that one exists
// (an admin is an ordinary person here: no role is read anywhere in this file). Writes run in one transaction and hand what
// happened to an `Outbox`; `flush` runs right after the commit, so a rollback publishes nothing. Server-only.
import { and, desc, eq, inArray, isNull, or, sql, type SQL } from 'drizzle-orm'
import type {
  ChatPreview,
  ConversationPageWire,
  ConversationRowWire,
  ConversationWire,
  DirectMessageInput,
  DirectSendResultWire,
  EditMessageInput,
  MemberWire,
  MessagePageWire,
  MessageWire,
  SendMessageInput,
  SharedPostWire,
} from '../../../shared/chat-api.ts'
import { DataError } from '../../../shared/domain/errors.ts'
import { newId } from '../../../shared/domain/ids.ts'
import type { ID, MessageImageView, PostImageView, PostType, User } from '../../../shared/domain/types.ts'
import { CHAT_LIMITS, canEdit, canSendDirect, directKey, messageHasContent, nextOwner, PREVIEW_MAX, previewOf } from '../../../shared/rules/chat.ts'
import { decodeCursor, encodeCursor } from '../../../shared/rules/feed.ts'
import { pairOf } from '../../../shared/rules/friends.ts'
import { displayText, mentionIds } from '../../../shared/rules/mentions.ts'
import type { SessionUser } from '../../_auth/session.ts'
import type { Db, DbOrTx, Tx } from '../../_db/client.ts'
import { toMessage, toPostImageView, toUser } from '../../_db/mappers.ts'
import {
  conversationMembers,
  conversations,
  friendships,
  media,
  messageImages,
  messages,
  postImages,
  posts,
  profiles,
  user,
  type ConversationMemberRow,
  type MessageRow,
} from '../../_db/schema.ts'
import type { BlobStore } from '../../_lib/blob-store.ts'
import type { RouteDeps } from '../routes/deps.ts'
import { Outbox } from '../../_realtime/publisher.ts'
import { flushOutbox, RATE } from './events.ts'
import { visibleToSql } from './chat-visible.ts'
import { lockPerson } from './locks.ts'
import { attachMedia, deleteMediaObjects, lockMedia, tagAttached } from './media.ts'
import { applyMentions, deleteMessageMentions, mentionableIn, resolveMentions, syncMentions } from './mentions.ts'
import { selectPeople } from './people.ts'

// --- Who sees which message ----------------------------------------------------------------------------------------

export { visibleToSql } // defined in chat-visible.ts (the media read rule needs it too, and chat.ts imports media.ts)

/**
 * The messages that count as unread for `userId` (`unreadIn` in shared/rules/chat.ts is the rule): visible, not mine (an
 * author who deleted their account is someone else), not deleted, not a system line, after the newest `last_read_message_id` of
 * any of the person's rows (so a rejoin does not turn period 1 unread again), and only in a conversation they are in now.
 */
function unreadSql(userId: ID): SQL {
  return and(
    visibleToSql(userId),
    isNull(messages.system),
    isNull(messages.deletedAt),
    sql`${messages.authorId} is distinct from ${userId}`,
    sql`${messages.id} > coalesce((select max(lr.last_read_message_id) from ${conversationMembers} as lr
      where lr.conversation_id = ${messages.conversationId} and lr.user_id = ${userId}), '')`,
    sql`exists (select 1 from ${conversationMembers} as ac
      where ac.conversation_id = ${messages.conversationId} and ac.user_id = ${userId} and ac.left_at is null)`,
  ) as SQL
}

const iso = (d: Date) => d.toISOString()
const stamp = (column: SQL | typeof conversations.createdAt) =>
  sql<string>`to_char((${column}) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`

/** The newest-first membership rows of one person in one conversation (every period). */
export async function myRows(x: DbOrTx, userId: ID, conversationId: ID): Promise<ConversationMemberRow[]> {
  return x
    .select()
    .from(conversationMembers)
    .where(and(eq(conversationMembers.conversationId, conversationId), eq(conversationMembers.userId, userId)))
    .orderBy(desc(conversationMembers.joinedAt), desc(conversationMembers.id))
}

export async function requireSeat(x: DbOrTx, userId: ID, conversationId: ID): Promise<ConversationMemberRow[]> {
  const rows = await myRows(x, userId, conversationId)
  if (rows.length === 0) throw new DataError('not_found', 'Conversation not found')
  return rows
}

export const notAMember = () => new DataError('forbidden', 'You are not in this conversation', 'not_member')

// --- Reading people, posts and message parts -----------------------------------------------------------------------------

async function peopleOf(x: DbOrTx, ids: readonly ID[]): Promise<Map<ID, User>> {
  const unique = [...new Set(ids)]
  if (unique.length === 0) return new Map()
  const rows = await selectPeople(x).where(inArray(user.id, unique))
  return new Map(rows.map(({ u, p }) => [u.id, toUser(u, p)]))
}

async function handlesOf(x: DbOrTx, texts: readonly (string | null | undefined)[]): Promise<(id: string) => string | undefined> {
  const wanted = [...new Set(texts.flatMap((t) => (t ? mentionIds(t) : [])))]
  const found = new Map<string, string>()
  if (wanted.length > 0) {
    for (const r of await x.select({ id: profiles.userId, handle: profiles.handle }).from(profiles).where(inArray(profiles.userId, wanted))) {
      found.set(r.id, r.handle)
    }
  }
  return (id) => found.get(id)
}

export async function bannedAmong(x: DbOrTx, ids: readonly ID[]): Promise<Set<ID>> {
  if (ids.length === 0) return new Set()
  const rows = await x.select({ id: user.id, banned: user.banned }).from(user).where(inArray(user.id, [...new Set(ids)]))
  return new Set(rows.filter((r) => r.banned === true).map((r) => r.id))
}

const cut = (text: string) => {
  const chars = Array.from(text)
  return chars.length <= PREVIEW_MAX ? text : chars.slice(0, PREVIEW_MAX).join('') + '…'
}
const firstLineOf = (text: string) => text.split(/\r?\n/).map((l) => l.trim()).find((l) => l !== '') ?? ''

/** What a message that shares a post shows, for each post id (a deleted post is `available: false`). */
async function sharedPostsOf(x: DbOrTx, ids: readonly ID[]): Promise<Map<ID, SharedPostWire>> {
  const out = new Map<ID, SharedPostWire>()
  const unique = [...new Set(ids)]
  if (unique.length === 0) return out
  const rows = await x.select().from(posts).where(inArray(posts.id, unique))
  const authors = await peopleOf(x, rows.map((r) => r.authorId))
  const handleOf = await handlesOf(x, rows.map((r) => r.caption))
  const images = await x
    .select({ image: postImages, m: { width: media.width, height: media.height, mime: media.mime, thumb: media.thumb } })
    .from(postImages)
    .innerJoin(media, eq(media.id, postImages.mediaId))
    .where(and(inArray(postImages.postId, rows.map((r) => r.id)), eq(postImages.position, 0)))
  const firstImage = new Map<ID, PostImageView>(images.map((r) => [r.image.postId, toPostImageView(r.image, r.m)]))
  for (const r of rows) {
    const author = authors.get(r.authorId)
    if (!author) continue
    const body = r.body as { prompt?: string; url?: string; code?: string }
    const source = r.caption && r.caption.trim() !== '' ? displayText(r.caption, handleOf) : (body.prompt ?? body.code ?? body.url ?? '')
    const image = firstImage.get(r.id)
    out.set(r.id, { id: r.id, available: true, author, kind: r.type as PostType, firstLine: cut(firstLineOf(source)), ...(image ? { image } : {}) })
  }
  for (const id of unique) if (!out.has(id)) out.set(id, { id, available: false })
  return out
}

/** Message rows as the wire sends them: images and shared posts read in two queries, a deleted message without its content. */
async function wiresOf(x: DbOrTx, rows: readonly MessageRow[]): Promise<MessageWire[]> {
  if (rows.length === 0) return []
  const imageRows = await x
    .select({ messageId: messageImages.messageId, mediaId: messageImages.mediaId, width: media.width, height: media.height, mime: media.mime })
    .from(messageImages)
    .innerJoin(media, eq(media.id, messageImages.mediaId))
    .where(inArray(messageImages.messageId, rows.map((r) => r.id)))
    .orderBy(messageImages.messageId, messageImages.position)
  const images = new Map<ID, MessageImageView[]>()
  for (const r of imageRows) {
    const list = images.get(r.messageId) ?? []
    list.push({ mediaId: r.mediaId, width: r.width, height: r.height, mime: r.mime as MessageImageView['mime'] })
    images.set(r.messageId, list)
  }
  const shared = await sharedPostsOf(x, rows.filter((r) => r.sharedPostId && !r.deletedAt).map((r) => r.sharedPostId!))
  return rows.map((r) => {
    const m = toMessage(r, images.get(r.id) ?? [])
    const gone = m.deletedAt !== undefined
    const post = r.sharedPostId ? shared.get(r.sharedPostId) : undefined
    return {
      id: m.id,
      conversationId: m.conversationId,
      ...(m.authorId ? { authorId: m.authorId } : {}),
      clientId: m.clientId,
      ...(!gone && m.body !== undefined ? { body: m.body } : {}),
      ...(!gone && m.code ? { code: m.code } : {}),
      images: gone ? [] : (m.images ?? []),
      ...(!gone && post ? { sharedPost: post } : {}),
      ...(m.system ? { system: m.system } : {}),
      createdAt: m.createdAt,
      ...(m.editedAt ? { editedAt: m.editedAt } : {}),
      ...(m.deletedAt ? { deletedAt: m.deletedAt } : {}),
    }
  })
}

// --- Conversation rows ---------------------------------------------------------------------------------------------------

/**
 * The list rows for these conversations, in the order given (all are conversations `me` has a period in). Reads: the
 * conversations, every member row, the people shown, the newest VISIBLE message of each (its preview and time) and the unread
 * counts: a fixed number of queries whatever the page size.
 */
async function rowsFor(x: DbOrTx, me: ID, ids: readonly ID[], online: ReadonlySet<ID> | undefined): Promise<ConversationRowWire[]> {
  if (ids.length === 0) return []
  const convs = new Map((await x.select().from(conversations).where(inArray(conversations.id, [...ids]))).map((c) => [c.id, c]))
  const members = await x.select().from(conversationMembers).where(inArray(conversationMembers.conversationId, [...ids]))
  const newest = await x
    .selectDistinctOn([messages.conversationId])
    .from(messages)
    .where(and(inArray(messages.conversationId, [...ids]), visibleToSql(me)))
    .orderBy(messages.conversationId, desc(messages.id))
  const unreadRows = await x
    .select({ id: messages.conversationId, n: sql<number>`count(*)::int` })
    .from(messages)
    .where(and(inArray(messages.conversationId, [...ids]), unreadSql(me)))
    .groupBy(messages.conversationId)
  const unread = new Map(unreadRows.map((r) => [r.id, r.n]))
  const withImage = newest.length
    ? new Set(
        (await x.select({ id: messageImages.messageId }).from(messageImages).where(inArray(messageImages.messageId, newest.map((m) => m.id)))).map((r) => r.id),
      )
    : new Set<ID>()
  const handleOf = await handlesOf(x, newest.map((m) => m.body))

  const byConv = new Map<ID, ConversationMemberRow[]>()
  for (const m of members) (byConv.get(m.conversationId) ?? byConv.set(m.conversationId, []).get(m.conversationId)!).push(m)
  const newestOf = new Map(newest.map((m) => [m.conversationId, m]))

  // The people to show: the other person of a direct conversation, the first two active others of a group, and the people a
  // system preview names.
  const shown = new Map<ID, ID[]>()
  const wanted = new Set<ID>()
  for (const id of ids) {
    const rows = knownRows(byConv.get(id) ?? [], me)
    const wasIn = wasInFor(rows, me)
    const active = [...new Map(rows.filter(wasIn).sort(byJoined).map((r) => [r.userId, r])).values()]
    const others = active.filter((r) => r.userId !== me)
    const pick =
      convs.get(id)?.kind === 'direct'
        ? ([...new Map(rows.filter((r) => r.userId !== me).sort(byJoined).map((r) => [r.userId, r])).values()].slice(0, 1))
        : (others.length > 0 ? others : active).slice(0, 2)
    shown.set(id, pick.map((r) => r.userId))
    for (const r of pick) wanted.add(r.userId)
    const sys = newestOf.get(id)?.system
    if (sys && !newestOf.get(id)?.deletedAt) for (const u of [sys.actorId, ...(sys.targetIds ?? [])]) wanted.add(u)
  }
  const people = await peopleOf(x, [...wanted])

  // Why the caller cannot send, for the list (the same rule as `get`): the other person of a direct conversation, banned or not
  // a friend any more. One query each for all rows.
  const otherIds = [...new Set(ids.flatMap((id) => (convs.get(id)?.kind === 'direct' ? (shown.get(id) ?? []).slice(0, 1) : [])))]
  const banned = await bannedAmong(x, otherIds)
  const friendIds = new Set<ID>()
  if (otherIds.length > 0) {
    const pairs = await x
      .select({ a: friendships.userA, b: friendships.userB })
      .from(friendships)
      .where(or(and(eq(friendships.userA, me), inArray(friendships.userB, otherIds)), and(eq(friendships.userB, me), inArray(friendships.userA, otherIds))))
    for (const p of pairs) friendIds.add(p.a === me ? p.b : p.a)
  }

  const out: ConversationRowWire[] = []
  for (const id of ids) {
    const c = convs.get(id)
    if (!c) continue
    const rows = byConv.get(id) ?? []
    const mine = rows.filter((r) => r.userId === me)
    const seat = mine.find((r) => r.leftAt === null) ?? [...mine].sort(byJoined).at(-1)
    const m = newestOf.get(id)
    const avatars = (shown.get(id) ?? []).map((u) => people.get(u)).filter((u): u is User => u !== undefined)
    const other = c.kind === 'direct' ? avatars[0] : undefined
    let readOnly: ConversationRowWire['readOnly']
    if (!mine.some((r) => r.leftAt === null)) readOnly = 'left'
    else if (c.kind === 'direct') readOnly = canSendDirect({ friends: other !== undefined && friendIds.has(other.id), otherBlocked: other !== undefined && banned.has(other.id) }) ?? undefined
    out.push({
      id,
      kind: c.kind as 'direct' | 'group',
      ...(c.name ? { name: c.name } : {}),
      ...(other ? { other } : {}),
      avatars,
      preview: m ? previewWire(m, withImage.has(m.id), handleOf, people) : { key: 'chat.preview.text', text: '' },
      ...(m ? { lastMessageAt: iso(m.createdAt) } : {}),
      unread: unread.get(id) ?? 0,
      muted: seat?.muted ?? false,
      ...(readOnly ? { readOnly } : {}),
      ...(other && online ? { online: online.has(other.id) } : {}),
    })
  }
  return out
}

const FAR = new Date(8.64e15)

/** Whether a membership row overlaps any of these periods (the person was in the conversation at the same time). */
const overlaps = (r: ConversationMemberRow, periods: readonly ConversationMemberRow[]) =>
  periods.some((p) => r.joinedAt < (p.leftAt ?? FAR) && (r.leftAt === null || r.leftAt > p.joinedAt))

/**
 * The membership rows of one conversation that `me` may know about. Someone in the conversation now knows its current members
 * and the former members who overlapped their periods. Someone who left knows only the rows that overlapped their own periods:
 * a person added after they left, and what that person did, stay hidden.
 */
function knownRows(rows: readonly ConversationMemberRow[], me: ID): ConversationMemberRow[] {
  const mine = rows.filter((r) => r.userId === me)
  const inNow = mine.some((r) => r.leftAt === null)
  return rows.filter((r) => r.userId === me || (inNow && r.leftAt === null) || overlaps(r, mine))
}

/**
 * Whether a row counts as "in the conversation" for `me`: now, for someone who is in it; as they were when `me` left, for
 * someone who left (never the other people as they are now, and never `me`). The one rule behind `active` and the avatars.
 */
function wasInFor(rows: readonly ConversationMemberRow[], me: ID): (r: ConversationMemberRow) => boolean {
  const mine = rows.filter((r) => r.userId === me)
  if (mine.length === 0 || mine.some((r) => r.leftAt === null)) return (r) => r.leftAt === null
  const left = Math.max(...mine.map((r) => r.leftAt!.getTime()))
  return (r) => r.userId !== me && (r.leftAt === null || r.leftAt.getTime() > left)
}

/**
 * The row that owns a group now: the active owner, or (when no active member is the owner, because an owner's account was
 * deleted and its membership cascaded away) the one `nextOwner` names, so a group is never left without someone to rename it
 * and remove members. Nothing is written for it here; the next group write (`open()` in chat-groups.ts) writes the role down, so
 * a later block of that person does not move the group.
 */
export function currentOwner(rows: readonly ConversationMemberRow[], banned: ReadonlySet<ID>): ConversationMemberRow | undefined {
  const active = rows.filter((r) => r.leftAt === null)
  const stored = active.find((r) => r.role === 'owner')
  if (stored) return stored
  const next = nextOwner(active.map((r) => ({ id: r.id, joinedAt: iso(r.joinedAt), leftAt: null, blocked: banned.has(r.userId) })))
  return next && active.find((r) => r.id === next.id)
}

const byJoined = (a: ConversationMemberRow, b: ConversationMemberRow) =>
  a.joinedAt.getTime() - b.joinedAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

function previewWire(m: MessageRow, hasImage: boolean, handleOf: (id: string) => string | undefined, people: ReadonlyMap<ID, User>): ChatPreview {
  const p = previewOf(
    {
      ...(m.body != null ? { body: m.body } : {}),
      ...(m.codeText != null ? { code: { text: m.codeText } } : {}),
      ...(hasImage ? { images: [{ mediaId: '' }] } : {}),
      ...(m.sharedPostId ? { sharedPostId: m.sharedPostId } : {}),
      ...(m.deletedAt ? { deletedAt: iso(m.deletedAt) } : {}),
      ...(m.system ? { system: m.system } : {}),
    },
    handleOf,
  )
  if (p.key !== 'chat.preview.system' || !p.system) return p
  const users = [p.system.actorId, ...(p.system.targetIds ?? [])].map((id) => people.get(id)).filter((u): u is User => u !== undefined)
  return { ...p, users }
}

// --- The repository --------------------------------------------------------------------------------------------------------

/**
 * `blobs` is a thunk, called only when images are involved (an attach on send, the objects of a deleted message), so a server
 * with no storage configured still serves every message that has none (as in posts.ts).
 */
export function createChatServer(db: Db, opts: { now?: () => Date; hub?: RouteDeps['hub']; blobs?: () => BlobStore | undefined } = {}) {
  const now = () => opts.now?.() ?? new Date()
  const store = () => opts.blobs?.()
  /** After the commit, with nothing awaited in between: the invalidations, then the events. Never throws. */
  const flush = (outbox: Outbox) => flushOutbox(db, opts, outbox)

  async function onlineSet(me: ID): Promise<Set<ID> | undefined> {
    const hub = opts.hub?.()
    if (!hub) return undefined
    try {
      return new Set(await hub.onlineFriends(me))
    } catch {
      return undefined
    }
  }

  async function findByClientId(x: DbOrTx, me: ID, clientId: string): Promise<MessageRow | undefined> {
    return (await x.select().from(messages).where(and(eq(messages.authorId, me), eq(messages.clientId, clientId))))[0]
  }

  /** Checks the per-person limit, then inserts the message and moves the conversation's `last_message_at`. */
  async function insertMessage(tx: DbOrTx, me: ID, conversationId: ID, input: SendMessageInput, at: Date): Promise<MessageRow> {
    const since = new Date(at.getTime() - RATE.messages.windowMin * 60_000)
    const [recent] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(messages)
      .where(and(eq(messages.authorId, me), sql`${messages.createdAt} > ${since}`))
    if ((recent?.n ?? 0) >= RATE.messages.max) throw new DataError('rate_limited', 'You are sending messages too fast. Try again in a minute.')
    if (input.sharedPostId !== undefined) {
      const [post] = await tx.select({ id: posts.id }).from(posts).where(eq(posts.id, input.sharedPostId))
      if (!post) throw new DataError('invalid', 'The shared post does not exist')
    }
    const [row] = await tx
      .insert(messages)
      .values({
        id: newId(),
        conversationId,
        authorId: me,
        clientId: input.clientId,
        body: input.body ?? null,
        codeText: input.code?.text ?? null,
        codeLabel: input.code?.label ?? null,
        sharedPostId: input.sharedPostId ?? null,
        createdAt: at,
        isSeed: false,
      })
      .returning()
    if (!row) throw new DataError('server', 'Insert failed')
    await tx
      .update(conversations)
      .set({ lastMessageAt: sql`greatest(coalesce(${conversations.lastMessageAt}, ${at}), ${at})` })
      .where(eq(conversations.id, conversationId))
    return row
  }

  /**
   * Inserts the message with everything that belongs to it, in the caller's transaction (the person and the conversation are
   * already locked, `at` is the one stamp of the write): the text with its mentions resolved against the conversation's active,
   * unblocked members (a token of anyone else is plain text), the row, the mention alerts, and the images (`attachMedia`: locks the
   * sender's rows in id order, then one `update … returning`; any image that is not the sender's ready, unattached chat image
   * is `invalid`/`media_invalid`). `attached` are the media ids the caller tags with `tagAttached` as the LAST statement of its
   * transaction (IM.10).
   */
  async function insertWithParts(
    tx: Tx,
    me: ID,
    conversationId: ID,
    input: SendMessageInput,
    at: Date,
    outbox: Outbox,
  ): Promise<{ row: MessageRow; attached: string[] }> {
    const resolved = input.body ? await resolveMentions(tx, 'message', input.body, await mentionableIn(tx, conversationId, at)) : undefined
    const row = await insertMessage(tx, me, conversationId, resolved ? { ...input, body: resolved.text } : input, at)
    if (resolved) {
      await applyMentions(tx, { type: 'message', id: row.id, conversationId, authorId: me }, resolved.ids, row.createdAt, outbox)
    }
    const attached = (input.images ?? []).map((i) => i.mediaId)
    if (attached.length > 0) {
      await attachMedia(tx, me, 'message', attached, row.createdAt)
      await tx.insert(messageImages).values(attached.map((mediaId, position) => ({ messageId: row.id, mediaId, position })))
    }
    return { row, attached }
  }

  return {
    /** `GET conversations?cursor`: 20 a page, newest activity first (a conversation the person left sorts by when they left). */
    async list(me: SessionUser, cursor?: string): Promise<ConversationPageWire> {
      const after = cursor === undefined ? undefined : decodeCursor(cursor)
      if (cursor !== undefined && !after) throw new DataError('invalid', 'Invalid cursor')
      const cm = conversationMembers
      const activity = sql`case when bool_or(${cm.leftAt} is null) then coalesce(${conversations.lastMessageAt}, ${conversations.createdAt}) else max(${cm.leftAt}) end`
      const page = await db
        .select({ id: conversations.id, at: stamp(activity) })
        .from(conversations)
        .innerJoin(cm, and(eq(cm.conversationId, conversations.id), eq(cm.userId, me.userId)))
        .groupBy(conversations.id)
        .having(after ? sql`(${activity}, ${conversations.id}) < (${after.createdAt}::timestamptz, ${after.id})` : undefined)
        .orderBy(desc(activity), desc(conversations.id))
        .limit(CHAT_LIMITS.listPageSize + 1)
      const shown = page.slice(0, CHAT_LIMITS.listPageSize)
      const last = shown.at(-1)
      const items = await rowsFor(db, me.userId, shown.map((r) => r.id), await onlineSet(me.userId))
      return {
        items,
        ...(page.length > shown.length && last ? { nextCursor: encodeCursor({ createdAt: last.at, id: last.id }) } : {}),
      }
    },

    /** `GET conversations/unread`: how many conversations hold unread messages and are not muted. */
    async unreadCount(me: SessionUser): Promise<{ count: number }> {
      const rows = await db
        .select({ id: messages.conversationId })
        .from(messages)
        .innerJoin(
          conversationMembers,
          and(
            eq(conversationMembers.conversationId, messages.conversationId),
            eq(conversationMembers.userId, me.userId),
            isNull(conversationMembers.leftAt),
            eq(conversationMembers.muted, false),
          ),
        )
        .where(unreadSql(me.userId))
        .groupBy(messages.conversationId)
      return { count: rows.length }
    },

    /** `GET conversations/direct?userId=`: the direct conversation with that person, or null. It never creates one. */
    async direct(me: SessionUser, userId: ID): Promise<ConversationWire | null> {
      if (userId === me.userId) return null
      const [c] = await db
        .select({ id: conversations.id })
        .from(conversations)
        .innerJoin(conversationMembers, and(eq(conversationMembers.conversationId, conversations.id), eq(conversationMembers.userId, me.userId)))
        .where(eq(conversations.directKey, directKey(me.userId, userId)))
        .limit(1)
      return c ? this.get(me, c.id) : null
    },

    /** `GET conversations/:id`. Former members who overlapped the caller's periods are listed, so old messages have an author. */
    async get(me: SessionUser, conversationId: ID): Promise<ConversationWire> {
      const mine = await requireSeat(db, me.userId, conversationId)
      const [row] = await rowsFor(db, me.userId, [conversationId], await onlineSet(me.userId))
      if (!row) throw new DataError('not_found', 'Conversation not found')
      const all = knownRows(await db.select().from(conversationMembers).where(eq(conversationMembers.conversationId, conversationId)), me.userId)
      const perUser = new Map<ID, ConversationMemberRow[]>()
      for (const r of all) (perUser.get(r.userId) ?? perUser.set(r.userId, []).get(r.userId)!).push(r)
      const listed = [...perUser.entries()]
      const inNow = mine.some((r) => r.leftAt === null)
      const wasIn = wasInFor(all, me.userId)
      const banned = await bannedAmong(db, [...perUser.keys()])
      const owner = inNow && row.kind === 'group' ? currentOwner(all, banned) : undefined
      // A read mark is a message id (a ULID, so a time): shown only when it names a message the caller can see. A caller who
      // left sees their own mark only: the others' marks are from after they left.
      const markOf = (r: ConversationMemberRow) => (inNow || r.userId === me.userId ? r.lastReadMessageId : null)
      const marks = [...new Set(all.map(markOf).filter((v): v is string => !!v))]
      const seen = new Set(
        marks.length === 0
          ? []
          : (
              await db
                .select({ id: messages.id })
                .from(messages)
                .where(and(eq(messages.conversationId, conversationId), inArray(messages.id, marks), visibleToSql(me.userId)))
            ).map((r) => r.id),
      )
      const people = await peopleOf(db, listed.map(([id]) => id))
      const members: MemberWire[] = listed
        .map(([userId, rows]) => {
          const person = people.get(userId)
          if (!person) return undefined
          const active = rows.find(wasIn)
          const lastRead = rows.map(markOf).filter((v): v is string => !!v && seen.has(v)).sort().at(-1)
          const first = [...rows].sort(byJoined)[0]!
          return {
            at: first.joinedAt.getTime(),
            id: first.id,
            wire: {
              userId,
              user: person,
              role: (owner ? owner.userId === userId : active?.role === 'owner') ? 'owner' : 'member',
              active: active !== undefined,
              blocked: banned.has(userId),
              ...(lastRead ? { lastReadMessageId: lastRead } : {}),
            } satisfies MemberWire,
          }
        })
        .filter((m): m is NonNullable<typeof m> => m !== undefined)
        .sort((a, b) => Number(b.wire.active) - Number(a.wire.active) || a.at - b.at || (a.id < b.id ? -1 : 1))
        .map((m) => m.wire)
      const mySeat = mine.find((r) => r.leftAt === null)
      let readOnly: ConversationWire['readOnly']
      if (!mySeat) readOnly = 'left'
      else if (row.kind === 'direct') {
        const otherId = row.other?.id
        const reason = canSendDirect({
          friends: otherId !== undefined && (await areFriends(db, me.userId, otherId)),
          otherBlocked: otherId !== undefined && banned.has(otherId),
        })
        if (reason) readOnly = reason
      }
      return { ...row, members, myRole: (owner ? owner.userId === me.userId : mySeat?.role === 'owner') ? 'owner' : 'member', ...(readOnly ? { readOnly } : {}) }
    },

    /**
     * `GET conversations/:id/messages`: pages of 30 from the messages visible to the caller (`visibleToSql`, in the query),
     * oldest first. No parameter: the newest page. `before=<id>`: the page before that message; `after=<id>`: the page
     * after it (catching up). `hasMore` says whether older (or, for `after`, newer) messages remain.
     */
    async messages(me: SessionUser, conversationId: ID, q: { before?: string; after?: string } = {}): Promise<MessagePageWire> {
      await requireSeat(db, me.userId, conversationId)
      const size = CHAT_LIMITS.pageSize
      const base = and(eq(messages.conversationId, conversationId), visibleToSql(me.userId))
      if (q.after !== undefined) {
        const rows = await db
          .select()
          .from(messages)
          .where(and(base, sql`${messages.id} > ${q.after}`))
          .orderBy(messages.id)
          .limit(size + 1)
        return { items: await wiresOf(db, rows.slice(0, size)), hasMore: rows.length > size }
      }
      const rows = await db
        .select()
        .from(messages)
        .where(and(base, q.before !== undefined ? sql`${messages.id} < ${q.before}` : undefined))
        .orderBy(desc(messages.id))
        .limit(size + 1)
      return { items: await wiresOf(db, rows.slice(0, size).reverse()), hasMore: rows.length > size }
    },

    /**
     * `POST conversations/:id/messages`. Order: the conversation is visible (else `not_found`), a retry of a `clientId` that
     * exists returns the stored message (no event, no rate check; another conversation's `clientId` is `invalid`), the caller
     * is a member now (`not_member`) and, in a direct conversation, still friends with an unblocked person, then the rate
     * limit, then the insert.
     */
    async send(me: SessionUser, conversationId: ID, input: SendMessageInput): Promise<MessageWire> {
      const outbox = new Outbox()
      const result = await recovering(() => db.transaction(async (tx) => {
        await lockPerson(tx, me.userId)
        // The conversation row too (a person, then a conversation, as every group write does): a leave or a removal and this send
        // are then one after the other, never at once, so no message is stamped after the sender's `left_at`.
        await lockConversation(tx, conversationId)
        // One `now` for the write, taken inside both locks: `created_at` and the rate window use it.
        const at = now()
        const seats = await requireSeat(tx, me.userId, conversationId)
        const hit = await findByClientId(tx, me.userId, input.clientId)
        if (hit) {
          if (hit.conversationId !== conversationId) throw new DataError('invalid', 'That clientId belongs to another conversation')
          return { message: (await wiresOf(tx, [hit]))[0]!, fresh: false }
        }
        if (!seats.some((s) => s.leftAt === null)) throw notAMember()
        const [conv] = await tx.select().from(conversations).where(eq(conversations.id, conversationId))
        if (!conv) throw new DataError('not_found', 'Conversation not found')
        if (conv.kind === 'direct') await requireCanSendDirect(tx, me.userId, conversationId)
        const { row, attached } = await insertWithParts(tx, me.userId, conversationId, input, await notBeforeSeats(tx, conversationId, at, me.userId), outbox)
        const message = (await wiresOf(tx, [row]))[0]!
        outbox.add({ t: 'message.new', message })
        await tagAttached(store, attached) // last: before the commit, after everything that can fail on the input
        return { message, fresh: true }
      }), async () => {
        const hit = await findByClientId(db, me.userId, input.clientId)
        if (!hit) return undefined
        if (hit.conversationId !== conversationId) throw new DataError('invalid', 'That clientId belongs to another conversation')
        return { message: (await wiresOf(db, [hit]))[0]!, fresh: false }
      })
      if (result.fresh) await flush(outbox)
      return result.message
    },

    /**
     * `POST conversations/direct/messages`: the first send to a friend. The conversation (if it does not exist), both member
     * rows and the message are written in one transaction stamped with one `now`, so nobody ever sees an empty conversation. Two
     * first sends racing (either person) meet at the unique `direct_key`: one conversation. A retry returns the stored message.
     */
    async sendDirect(me: SessionUser, input: DirectMessageInput): Promise<DirectSendResultWire> {
      const { userId, ...send } = input
      const outbox = new Outbox()
      const key = directKey(me.userId, userId)
      const result = await recovering(() => db.transaction(async (tx) => {
        await lockPerson(tx, me.userId)
        let at = now() // one `now` for the whole write, taken inside the lock (again inside the conversation's, when it exists)
        const hit = await findByClientId(tx, me.userId, send.clientId)
        if (hit) {
          const [c] = await tx.select({ key: conversations.directKey }).from(conversations).where(eq(conversations.id, hit.conversationId))
          if (c?.key !== key) throw new DataError('invalid', 'That clientId belongs to another conversation')
          return { conversationId: hit.conversationId, message: (await wiresOf(tx, [hit]))[0]!, fresh: false }
        }
        if (userId === me.userId) throw new DataError('invalid', 'You cannot message yourself')
        const [other] = await tx.select({ id: profiles.userId, banned: user.banned }).from(profiles).innerJoin(user, eq(user.id, profiles.userId)).where(eq(profiles.userId, userId))
        if (!other) throw new DataError('not_found', 'Person not found')
        const refusal = canSendDirect({ friends: await areFriends(tx, me.userId, userId), otherBlocked: other.banned === true })
        if (refusal) throw refusedDirect(refusal)

        // The row first: a racing first send blocks here until the winner commits, then reads the winner's conversation.
        const [created] = await tx
          .insert(conversations)
          .values({ id: newId(), kind: 'direct', directKey: key, createdBy: me.userId, createdAt: at, lastMessageAt: at, isSeed: false })
          .onConflictDoNothing({ target: conversations.directKey })
          .returning({ id: conversations.id })
        let conversationId = created?.id
        if (conversationId) {
          await tx.insert(conversationMembers).values(
            [me.userId, userId].map((u) => ({ id: newId(), conversationId: conversationId!, userId: u, role: 'member', joinedAt: at, isSeed: false })),
          )
          outbox.invalidate(conversationId)
          outbox.add({ t: 'conversation.changed', conversationId })
        } else {
          const [existing] = await tx.select({ id: conversations.id }).from(conversations).where(eq(conversations.directKey, key))
          if (!existing) throw new DataError('conflict', 'Please try again')
          conversationId = existing.id
          await lockConversation(tx, conversationId)
          at = now()
          const seats = await requireSeat(tx, me.userId, conversationId)
          if (!seats.some((s) => s.leftAt === null)) throw notAMember()
        }
        // A racing first send found the winner's seats, which began at the winner's `now`: never stamp before them.
        const { row, attached } = await insertWithParts(tx, me.userId, conversationId, send, await notBeforeSeats(tx, conversationId, at), outbox)
        const message = (await wiresOf(tx, [row]))[0]!
        outbox.add({ t: 'message.new', message })
        await tagAttached(store, attached) // last, as in `send`
        return { conversationId, message, fresh: true }
      }), async () => {
        const hit = await findByClientId(db, me.userId, send.clientId)
        if (!hit) return undefined
        const [c] = await db.select({ key: conversations.directKey }).from(conversations).where(eq(conversations.id, hit.conversationId))
        if (c?.key !== key) throw new DataError('invalid', 'That clientId belongs to another conversation')
        return { conversationId: hit.conversationId, message: (await wiresOf(db, [hit]))[0]!, fresh: false }
      })
      if (result.fresh) await flush(outbox)
      return { conversationId: result.conversationId, message: result.message }
    },

    /**
     * `PATCH messages/:id`: the author's text and/or code within 15 minutes (`canEdit`). `''` removes the text, a blank code
     * removes the code; a message left with nothing is `invalid`. Setting what is already stored changes nothing and publishes nothing.
     */
    async edit(me: SessionUser, messageId: ID, input: EditMessageInput): Promise<MessageWire> {
      const outbox = new Outbox()
      const result = await db.transaction(async (tx) => {
        const at = await lockForWrite(tx, me.userId, messageId, now)
        const row = await lockVisible(tx, me.userId, messageId)
        const refusal = canEdit(
          { authorId: row.authorId, system: row.system, createdAt: iso(row.createdAt), deletedAt: row.deletedAt ? iso(row.deletedAt) : null },
          me.userId,
          at,
        )
        if (refusal === 'not_author' || refusal === 'deleted') throw new DataError('not_found', 'Message not found')
        const seats = await myRows(tx, me.userId, row.conversationId)
        if (!seats.some((s) => s.leftAt === null)) throw notAMember()
        if (refusal === 'edit_window') throw new DataError('forbidden', 'Messages can be edited for 15 minutes', 'edit_window')

        let body = input.body !== undefined ? (input.body === '' ? null : input.body) : row.body
        let codeText = row.codeText
        let codeLabel = row.codeLabel
        if (input.code !== undefined) {
          const blank = input.code.text.trim() === ''
          codeText = blank ? null : input.code.text
          codeLabel = blank || !input.code.label ? null : input.code.label
        }
        const [images] = await tx.select({ n: sql<number>`count(*)::int` }).from(messageImages).where(eq(messageImages.messageId, row.id))
        const has = messageHasContent({
          ...(body !== null ? { body } : {}),
          ...(codeText !== null ? { code: { text: codeText } } : {}),
          ...((images?.n ?? 0) > 0 ? { images: [{ mediaId: '' }] } : {}),
          ...(row.sharedPostId ? { sharedPostId: row.sharedPostId } : {}),
        })
        if (!has) throw new DataError('invalid', 'A message cannot be empty')
        if (body === row.body && codeText === row.codeText && codeLabel === row.codeLabel) {
          return { message: (await wiresOf(tx, [row]))[0]!, changed: false }
        }
        if (body !== row.body) {
          // The new text's mentions, against the conversation's people as they are now: added people are alerted once, removed
          // people lose the alert they have not read, and a token of someone who is no longer a member becomes plain text.
          const source = { type: 'message', id: row.id, conversationId: row.conversationId, authorId: me.userId } as const
          if (body === null) await applyMentions(tx, source, [], at, outbox)
          else body = await syncMentions(tx, source, body, at, outbox, await mentionableIn(tx, row.conversationId, row.createdAt))
        }
        const [updated] = await tx
          .update(messages)
          .set({ body, codeText, codeLabel, editedAt: at })
          .where(eq(messages.id, row.id))
          .returning()
        if (!updated) throw new DataError('not_found', 'Message not found')
        const message = (await wiresOf(tx, [updated]))[0]!
        outbox.add({ t: 'message.edited', message })
        return { message, changed: true }
      })
      if (result.changed) await flush(outbox)
      return result.message
    },

    /**
     * `DELETE messages/:id`: the author only, and only while a member (an admin is nobody special here; a system line is nobody's). The row stays so the
     * thread keeps its place, without text, code, shared post or images. Deleting again changes nothing.
     */
    async remove(me: SessionUser, messageId: ID): Promise<void> {
      const outbox = new Outbox()
      const result = await db.transaction(async (tx) => {
        const at = await lockForWrite(tx, me.userId, messageId, now)
        const row = await lockVisible(tx, me.userId, messageId)
        if (row.system != null || row.authorId !== me.userId) throw new DataError('not_found', 'Message not found')
        // A person who left is read-only (RC-spec §5): they cannot delete either.
        if (!(await myRows(tx, me.userId, row.conversationId)).some((s) => s.leftAt === null)) throw notAMember()
        if (row.deletedAt) return { changed: false, mediaIds: [] as string[] }
        await tx.update(messages).set({ deletedAt: at, body: null, codeText: null, codeLabel: null, sharedPostId: null }).where(eq(messages.id, row.id))
        // A deleted message mentions nobody: its unread alerts go, a read one stays.
        await deleteMessageMentions(tx, row.id, outbox)
        // The images go with it: the rows (in id order after the person and the conversation, as in IM.10) and, after the commit, the
        // objects. Attached media keep `attached_at`, so the IM.11 stale sweep would never remove them.
        const mediaIds = (await tx.select({ id: messageImages.mediaId }).from(messageImages).where(eq(messageImages.messageId, row.id))).map((r) => r.id)
        await lockMedia(tx, me.userId, mediaIds)
        await tx.delete(messageImages).where(eq(messageImages.messageId, row.id))
        if (mediaIds.length > 0) await tx.delete(media).where(inArray(media.id, mediaIds))
        outbox.add({ t: 'message.deleted', conversationId: row.conversationId, id: row.id })
        return { changed: true, mediaIds }
      })
      if (!result.changed) return
      await flush(outbox)
      await deleteMediaObjects(store, result.mediaIds) // a failure is logged by name and left for media:orphans
    },

    /**
     * `PUT conversations/:id/read`: moves the caller's `last_read_message_id` forward only (an older id changes nothing) and
     * tells the members. The message must be one the caller can see. A person who left has nothing unread: nothing changes.
     */
    async markRead(me: SessionUser, conversationId: ID, messageId: ID): Promise<void> {
      const outbox = new Outbox()
      const moved = await db.transaction(async (tx) => {
        const seats = await requireSeat(tx, me.userId, conversationId)
        const [seen] = await tx
          .select({ id: messages.id })
          .from(messages)
          .where(and(eq(messages.id, messageId), eq(messages.conversationId, conversationId), visibleToSql(me.userId)))
        if (!seen) throw new DataError('not_found', 'Message not found')
        const seat = seats.find((s) => s.leftAt === null)
        if (!seat) return false
        const current = seats.map((s) => s.lastReadMessageId).filter((v): v is string => !!v).sort().at(-1)
        if (current !== undefined && messageId <= current) return false
        // One conditional update: a racing read of a newer message can never be overwritten by an older one, and only the update
        // that moved the mark publishes.
        const moved = await tx
          .update(conversationMembers)
          .set({ lastReadMessageId: messageId })
          .where(and(eq(conversationMembers.id, seat.id), sql`(${conversationMembers.lastReadMessageId} is null or ${conversationMembers.lastReadMessageId} < ${messageId})`))
          .returning({ id: conversationMembers.id })
        if (moved.length === 0) return false
        outbox.add({ t: 'read', conversationId, userId: me.userId, messageId })
        return true
      })
      if (moved) await flush(outbox)
    },

    /** `GET presence`: the friends who are online and shown, from the hub (none without one). */
    async presence(me: SessionUser): Promise<{ online: ID[] }> {
      return { online: [...((await onlineSet(me.userId)) ?? [])] }
    },
  }
}
export type ChatServer = ReturnType<typeof createChatServer>

// --- Shared checks ----------------------------------------------------------------------------------------------------

export async function areFriends(x: DbOrTx, a: ID, b: ID): Promise<boolean> {
  const pair = pairOf(a, b)
  const [row] = await x
    .select({ a: friendships.userA })
    .from(friendships)
    .where(and(eq(friendships.userA, pair.userA), eq(friendships.userB, pair.userB)))
  return row !== undefined
}

function refusedDirect(reason: 'not_friends' | 'blocked'): DataError {
  return reason === 'blocked'
    ? new DataError('forbidden', 'You cannot message this person', 'blocked')
    : new DataError('forbidden', 'You can only message your friends', 'not_friends')
}

/** In an existing direct conversation: the other person is still a friend and not blocked. */
async function requireCanSendDirect(tx: DbOrTx, me: ID, conversationId: ID): Promise<void> {
  const [other] = await tx
    .select({ id: conversationMembers.userId, banned: user.banned })
    .from(conversationMembers)
    .innerJoin(user, eq(user.id, conversationMembers.userId))
    .where(and(eq(conversationMembers.conversationId, conversationId), sql`${conversationMembers.userId} <> ${me}`))
    .limit(1)
  // The other account is gone: nobody to message.
  if (!other) throw refusedDirect('not_friends')
  const refusal = canSendDirect({ friends: await areFriends(tx, me, other.id), otherBlocked: other.banned === true })
  if (refusal) throw refusedDirect(refusal)
}

/** The conversation row, locked `FOR NO KEY UPDATE` (not `FOR SHARE`: a message insert's own foreign-key check must not wait on a sender). */
async function lockConversation(tx: Tx, conversationId: ID): Promise<void> {
  await tx.select({ id: conversations.id }).from(conversations).where(eq(conversations.id, conversationId)).for('no key update')
}

/**
 * The start of an edit or a delete: the person, then the message's conversation (the same order as a send and every group write),
 * and only then one `now`, so a leave or removal and this write are one after the other. A message that does not exist is
 * `not_found`; one the caller cannot see is found out by `lockVisible` right after.
 */
async function lockForWrite(tx: Tx, me: ID, messageId: ID, now: () => Date): Promise<Date> {
  await lockPerson(tx, me)
  const [m] = await tx.select({ c: messages.conversationId }).from(messages).where(eq(messages.id, messageId))
  if (!m) throw new DataError('not_found', 'Message not found')
  await lockConversation(tx, m.c)
  return now()
}

/** The message row, locked, when the caller can see it (`visibleToSql`); otherwise `not_found`. */
async function lockVisible(tx: DbOrTx, me: ID, messageId: ID): Promise<MessageRow> {
  const [row] = await tx
    .select()
    .from(messages)
    .where(and(eq(messages.id, messageId), visibleToSql(me)))
    .for('update')
  if (!row) throw new DataError('not_found', 'Message not found')
  return row
}

/**
 * `at`, or the start of the current seats when that is later: of one person (`userId`: a group, where a later member must not
 * see an earlier message) or of everyone (a direct conversation: a racing first send found the winner's seats, which began at the
 * winner's clock, and a message stamped before them would be visible to nobody).
 */
async function notBeforeSeats(tx: DbOrTx, conversationId: ID, at: Date, userId?: ID): Promise<Date> {
  const [row] = await tx
    .select({ joined: sql`max(${conversationMembers.joinedAt})`.mapWith(conversationMembers.joinedAt) })
    .from(conversationMembers)
    .where(
      and(
        eq(conversationMembers.conversationId, conversationId),
        isNull(conversationMembers.leftAt),
        userId === undefined ? undefined : eq(conversationMembers.userId, userId),
      ),
    )
  return row?.joined && row.joined > at ? row.joined : at
}

/**
 * Runs a send. When another request of the same person stored the same `clientId` meanwhile (the unique index on
 * `(author_id, client_id)` fires, the transaction is gone), `replay` reads the stored message and the call answers with it,
 * with no event: the retry rule holds even for a writer that does not take the person lock.
 */
async function recovering<T>(run: () => Promise<T>, replay: () => Promise<T | undefined>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    const e = error as { code?: string; constraint?: string; cause?: { code?: string; constraint?: string } }
    const duplicate = (e.code ?? e.cause?.code) === '23505' && (e.constraint ?? e.cause?.constraint) === 'messages_author_client_idx'
    if (!duplicate) throw error
    const stored = await replay()
    if (stored === undefined) throw error
    return stored
  }
}
