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
  leftAt?: string | null
}

/** A system line's payload (the `system` field of a message); the UI renders it with `chat.system.<kind>`. */
export interface ChatSystem {
  kind: 'created' | 'added' | 'removed' | 'left' | 'renamed'
  actorId: ID
  targetIds?: readonly ID[]
  name?: string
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
    if (p.leftAt == null) return true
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
  m: { authorId?: ID | null; system?: ChatSystem | null; createdAt: string; deletedAt?: string | null },
  me: ID,
  now: number | Date,
): null | 'not_author' | 'edit_window' | 'deleted' {
  // A system line is never edited. A message whose author account is gone (`author_id` set to null) is nobody's.
  if (m.system != null || m.authorId == null || m.authorId !== me) return 'not_author'
  if (m.deletedAt != null) return 'deleted'
  const created = Date.parse(m.createdAt)
  const at = typeof now === 'number' ? now : now.getTime()
  if (Number.isNaN(created) || at - created > CHAT_LIMITS.editWindowMs) return 'edit_window'
  return null
}

/** A member who still takes a seat in a group: not left and not blocked (a blocked member never counts toward the 20). */
export function countsTowardLimit(m: { leftAt?: string | null; blocked?: boolean }): boolean {
  return m.leftAt == null && m.blocked !== true
}

/**
 * May the actor add the target to a group? The actor is a member, so they see the member list, "Blocked" labels and the
 * count; nothing here hides group facts from them. `activeCount` is the number of members who `countsTowardLimit`.
 * The order gives the most useful reason first: not the actor's friend (they may only add their own), already a member
 * (nothing to do, whatever else is true), blocked (cannot be fixed by waiting), group full (the last thing to try).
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
 * Who owns the group when the owner leaves. Pass the remaining members (the leaver is removed or has `leftAt`). It
 * picks the active, unblocked member who joined earliest, then the lowest `id` (a ULID, so also the earliest row). If
 * only blocked members are active it falls back to the earliest of them, so a group that still has listed members is
 * never left without an owner. `undefined` only when nobody is active (the group is then deleted). Members with an
 * unreadable `joinedAt` are skipped. Does not change its input.
 */
export function nextOwner<M extends { id: ID; joinedAt: string; leftAt?: string | null; blocked?: boolean }>(
  members: readonly M[],
): M | undefined {
  const earliest = (list: readonly M[]): M | undefined => {
    let best: M | undefined
    let bestAt = Infinity
    for (const m of list) {
      const at = Date.parse(m.joinedAt)
      if (Number.isNaN(at)) continue
      if (best === undefined || at < bestAt || (at === bestAt && m.id < best.id)) {
        best = m
        bestAt = at
      }
    }
    return best
  }
  const active = members.filter((m) => m.leftAt == null)
  return earliest(active.filter((m) => m.blocked !== true)) ?? earliest(active)
}

/**
 * Unread messages for `me`: after `lastReadId` (ULIDs sort by time), not mine, not deleted, not a system line (judged by
 * `system`, not by a missing author: `author_id` becomes null when an account is deleted, and that message is still
 * someone else's). The caller passes only messages `visibleIn` the person's periods, and the `lastReadId` stored on
 * their CURRENT (newest) membership row. After a rejoin, earlier periods must not turn unread again: the gap is not in
 * the list, and a new row with no `lastReadMessageId` should inherit the newest read id of the earlier rows (or the
 * caller passes the latest of them), so period 1 stays read.
 */
export function unreadIn(
  messages: readonly { id: ID; authorId?: ID | null; deletedAt?: string | null; system?: unknown }[],
  me: ID,
  lastReadId?: ID | null,
): number {
  let n = 0
  for (const m of messages) {
    if (lastReadId != null && m.id <= lastReadId) continue
    if (m.system != null || m.authorId === me || m.deletedAt != null) continue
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

/** Characters of text in a preview (counted as code points); longer text is cut and ends in an ellipsis. */
export const PREVIEW_MAX = 140

export type PreviewKey =
  | 'chat.preview.deleted'
  | 'chat.preview.photo'
  | 'chat.preview.code'
  | 'chat.preview.sharedPost'
  | 'chat.preview.text'
  | 'chat.preview.system'

/**
 * The one-line preview of a message for the conversation list: an i18n key, plus `text` for `chat.preview.text` (mention
 * tokens as `@handle`, line breaks and runs of spaces collapsed, cut at PREVIEW_MAX characters with `…`; the UI may
 * truncate further) or the whole `system` object for `chat.preview.system` (the UI renders it with `chat.system.<kind>`).
 * Text wins over images, images over code, code over a shared post. A deleted message hides its content.
 */
export function previewOf(
  m: Content & { deletedAt?: string | null; system?: ChatSystem | null },
  handleOf: HandleOf,
): { key: PreviewKey; text?: string; system?: ChatSystem } {
  if (m.deletedAt != null) return { key: 'chat.preview.deleted' }
  if (m.system != null) return { key: 'chat.preview.system', system: m.system }
  if (m.body != null) {
    const text = cutPreview(displayText(m.body, handleOf).replace(/\s+/g, ' ').trim())
    if (text !== '') return { key: 'chat.preview.text', text }
  }
  if (m.images !== undefined && m.images.length > 0) return { key: 'chat.preview.photo' }
  if (m.code != null && m.code.text.trim() !== '') return { key: 'chat.preview.code' }
  if (m.sharedPostId != null) return { key: 'chat.preview.sharedPost' }
  return { key: 'chat.preview.text', text: '' }
}

// Cuts already-displayed text (no tokens left, so nothing to break) by code points, never inside a surrogate pair.
function cutPreview(text: string): string {
  const chars = Array.from(text)
  return chars.length <= PREVIEW_MAX ? text : chars.slice(0, PREVIEW_MAX).join('') + '…'
}
