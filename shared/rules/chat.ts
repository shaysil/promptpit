// Chat rules (RC-spec §4, §5): who may message whom, group rules, the edit window, what a person may see by membership
// period, the unread count and the preview text. Pure: no I/O, no clock (callers pass `now`). The server applies the
// writes; the UI uses these to decide what to show. Visibility by membership period lives ONLY here (`visibleIn`).
import type { ID, PostImage } from '../domain/types.ts'
import { displayText, type HandleOf } from './mentions.ts'

export const CHAT_LIMITS = {
  groupMax: 20,
  groupMinFriends: 2,
  nameMax: 60,
  bodyMax: 4000,
  codeMax: 20000,
  codeLabelMax: 30,
  imagesMax: 4,
  editWindowMs: 900_000,
  pageSize: 30,
  listPageSize: 20,
  codeCollapseLines: 12,
  dockMinWidth: 1120,
  dockWindows: 3,
} as const

/** The key of the one direct conversation between two people: the sorted ids, so both orders give the same key. */
export function directKey(a: ID, b: ID): string {
  return a < b ? `${a}:${b}` : `${b}:${a}`
}

/** One membership period (one `conversation_members` row). `leftAt` is absent while the person is a member. */
export interface Period {
  joinedAt: string
  leftAt?: string
}

/**
 * Whether a message made at `createdAt` is visible to a person with these membership periods: in a period when
 * `joinedAt <= t && (!leftAt || t < leftAt)`. A message exactly at `joinedAt` is visible and one exactly at `leftAt`
 * is not. A person who left and came back sees every period they were in and never the gap between them. The server
 * stamps a period row and its system line with one `now`, so "X added Maya" shows to Maya and "Maya left" does not.
 * Instants are compared, not strings (offsets and fraction digits may differ); an unreadable time is not visible.
 */
export function visibleIn(periods: readonly Period[], createdAt: string): boolean {
  const t = Date.parse(createdAt)
  if (Number.isNaN(t)) return false
  return periods.some((p) => {
    const from = Date.parse(p.joinedAt)
    if (Number.isNaN(from) || from > t) return false
    if (p.leftAt === undefined) return true
    const to = Date.parse(p.leftAt)
    return !Number.isNaN(to) && t < to
  })
}

/** May the sender message this person directly? A block is named before a missing friendship. */
export function canSendDirect(ctx: { friends: boolean; otherBlocked: boolean }): null | 'not_friends' | 'blocked' {
  if (ctx.otherBlocked) return 'blocked'
  if (!ctx.friends) return 'not_friends'
  return null
}

/** The edit window: `now - createdAt <= editWindowMs` (900,000 ms is allowed, 900,001 is not). */
export function canEdit(
  m: { authorId?: ID; createdAt: string; deletedAt?: string },
  me: ID,
  now: number | Date,
): null | 'not_author' | 'edit_window' | 'deleted' {
  if (m.authorId === undefined || m.authorId !== me) return 'not_author'
  if (m.deletedAt !== undefined) return 'deleted'
  const created = Date.parse(m.createdAt)
  const at = typeof now === 'number' ? now : now.getTime()
  if (Number.isNaN(created) || at - created > CHAT_LIMITS.editWindowMs) return 'edit_window'
  return null
}

/** A member who still takes a seat in a group: not left and not blocked (a blocked member never counts toward the 20). */
export function countsTowardLimit(m: { leftAt?: string; blocked?: boolean }): boolean {
  return m.leftAt === undefined && m.blocked !== true
}

/**
 * May the actor add the target to a group? `activeCount` is the number of members who `countsTowardLimit`. Checked in
 * this order, so a stranger learns nothing about a block or a full group: not a friend of the actor, already a member,
 * blocked, group full.
 */
export function canAddMember(ctx: {
  actorFriendIds: ReadonlySet<ID> | readonly ID[]
  activeCount: number
  targetId: ID
  targetActive: boolean
  targetBlocked: boolean
}): null | 'not_friends' | 'group_full' | 'already_member' | 'blocked' {
  const friends = ctx.actorFriendIds
  const isFriend = friends instanceof Set ? friends.has(ctx.targetId) : (friends as readonly ID[]).includes(ctx.targetId)
  if (!isFriend) return 'not_friends'
  if (ctx.targetActive) return 'already_member'
  if (ctx.targetBlocked) return 'blocked'
  if (ctx.activeCount >= CHAT_LIMITS.groupMax) return 'group_full'
  return null
}

/**
 * Who owns the group when the owner leaves: of the members who still count toward the limit, the one who joined
 * earliest, then the lowest `id` (a ULID, so also the earliest row). Pass the remaining members; `undefined` when
 * nobody is left. Does not change its input.
 */
export function nextOwner<M extends { id: ID; joinedAt: string; leftAt?: string; blocked?: boolean }>(
  members: readonly M[],
): M | undefined {
  let best: M | undefined
  let bestAt = Infinity
  for (const m of members) {
    if (!countsTowardLimit(m)) continue
    const at = Date.parse(m.joinedAt)
    if (best === undefined || at < bestAt || (at === bestAt && m.id < best.id)) {
      best = m
      bestAt = at
    }
  }
  return best
}

/**
 * Unread messages for `me`: after `lastReadId` (ULIDs sort by time), not mine, not deleted, not a system line. The
 * caller passes only messages `visibleIn` the person's periods.
 */
export function unreadIn(
  messages: readonly { id: ID; authorId?: ID; deletedAt?: string }[],
  me: ID,
  lastReadId?: ID,
): number {
  let n = 0
  for (const m of messages) {
    if (lastReadId !== undefined && m.id <= lastReadId) continue
    if (m.authorId === undefined || m.authorId === me || m.deletedAt !== undefined) continue
    n++
  }
  return n
}

/** The Messages badge: how many conversations are unread and not muted (conversations, not messages). */
export function badgeCount(rows: readonly { unread: number | boolean; muted: boolean }[]): number {
  return rows.filter((r) => !r.muted && Boolean(r.unread)).length
}

/** The message parts a person can send. */
interface Content {
  body?: string
  code?: { text: string; label?: string }
  images?: readonly PostImage[]
  sharedPostId?: ID
}

/** Whether a message holds anything: non-blank text, non-blank code, an image or a shared post. */
export function messageHasContent(m: Content): boolean {
  return (
    (m.body !== undefined && m.body.trim() !== '') ||
    (m.code !== undefined && m.code.text.trim() !== '') ||
    (m.images !== undefined && m.images.length > 0) ||
    m.sharedPostId !== undefined
  )
}

export type PreviewKey =
  | 'chat.preview.deleted'
  | 'chat.preview.photo'
  | 'chat.preview.code'
  | 'chat.preview.sharedPost'
  | 'chat.preview.text'
  | 'chat.preview.system'

/**
 * The one-line preview of a message for the conversation list: an i18n key, plus `text` for `chat.preview.text` (mention
 * tokens as `@handle`, line breaks and runs of spaces collapsed; the UI truncates). Text wins over images, images over
 * code, code over a shared post. A deleted message hides its content.
 */
export function previewOf(
  m: Content & { deletedAt?: string; system?: { kind: string } },
  handleOf: HandleOf,
): { key: PreviewKey; text?: string } {
  if (m.deletedAt !== undefined) return { key: 'chat.preview.deleted' }
  if (m.system !== undefined) return { key: 'chat.preview.system' }
  if (m.body !== undefined) {
    const text = displayText(m.body, handleOf).replace(/\s+/g, ' ').trim()
    if (text !== '') return { key: 'chat.preview.text', text }
  }
  if (m.images !== undefined && m.images.length > 0) return { key: 'chat.preview.photo' }
  if (m.code !== undefined && m.code.text.trim() !== '') return { key: 'chat.preview.code' }
  if (m.sharedPostId !== undefined) return { key: 'chat.preview.sharedPost' }
  return { key: 'chat.preview.text', text: '' }
}
