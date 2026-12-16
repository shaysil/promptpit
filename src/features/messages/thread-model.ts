// The pure part of the thread (RC-spec §4): which rows the list shows, in what groups, and who has seen what. No React, no clock
// (callers pass `now`), so the rules are tested without a screen.
import type { MemberWire } from '@shared/chat-api.ts'
import type { ThreadMessage } from '@/data/chat-hooks'
import type { User } from '@/data/types'

export type Row =
  | { type: 'day'; key: string; at: string }
  | { type: 'system'; key: string; message: ThreadMessage }
  | {
      type: 'message'
      key: string
      message: ThreadMessage
      /** Written by the signed-in person: at the inline-end. */
      own: boolean
      /** The first and the last of a run by one sender on one day. */
      first: boolean
      last: boolean
      /** The author's name above the message: someone else's, first of a run, in a group. */
      showName: boolean
    }

const pad = (n: number) => String(n).padStart(2, '0')

/** The local calendar day of an instant, as a sortable key. */
export function dayKey(iso: string): string {
  const d = new Date(iso)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** "Today" and "Yesterday" by the reader's local day; anything else is shown as a date. */
export function dayKind(iso: string, now: Date): 'today' | 'yesterday' | 'date' {
  const key = dayKey(iso)
  if (key === dayKey(now.toISOString())) return 'today'
  const before = new Date(now)
  before.setDate(before.getDate() - 1)
  return key === dayKey(before.toISOString()) ? 'yesterday' : 'date'
}

/**
 * The rows of a thread, oldest first: a separator before the first message of each day, a system line on its own, and
 * messages with where they sit in a run of one sender (`first`, `last`) so the list can space and name them.
 */
export function buildRows(messages: readonly ThreadMessage[], me: string | undefined, kind: 'direct' | 'group'): Row[] {
  const rows: Row[] = []
  let day = ''
  let run: { authorId: string | undefined } | undefined
  for (const message of messages) {
    const key = dayKey(message.createdAt)
    if (key !== day) {
      day = key
      run = undefined
      rows.push({ type: 'day', key: `day-${key}`, at: message.createdAt })
    }
    if (message.system) {
      run = undefined
      rows.push({ type: 'system', key: message.id, message })
      continue
    }
    const first = !run || run.authorId !== message.authorId
    const own = message.authorId !== undefined && message.authorId === me
    rows.push({ type: 'message', key: message.id, message, own, first, last: true, showName: kind === 'group' && !own && first })
    // The one before it was last of its run unless this message continues it.
    if (!first) {
      for (let i = rows.length - 2; i >= 0; i--) {
        const before = rows[i]!
        if (before.type === 'message') {
          before.last = false
          break
        }
      }
    }
    run = { authorId: message.authorId }
  }
  return rows
}

export interface Receipt {
  /** The message the line sits under. */
  messageId: string
  readers: User[]
}

/**
 * "Seen" (RC-spec §4). A direct chat: under the newest of my messages the other person has read. A group: under my newest
 * message, with the members who have read up to it. A send that waits or failed, a deleted message and a former member
 * never count. Ids are ULIDs, so reading up to an id covers every older message too.
 */
export function receiptFor(
  messages: readonly ThreadMessage[],
  me: string | undefined,
  members: readonly MemberWire[],
  kind: 'direct' | 'group',
): Receipt | null {
  if (me === undefined) return null
  const others = members.filter((m) => m.userId !== me && m.active)
  const mine = messages.filter((m) => m.authorId === me && !m.system && !m.pending && !m.deletedAt)
  const readBy = (id: string) => others.filter((m) => m.lastReadMessageId !== undefined && m.lastReadMessageId >= id)
  if (kind === 'group') {
    const newest = mine.at(-1)
    if (!newest) return null
    const readers = readBy(newest.id)
    return readers.length > 0 ? { messageId: newest.id, readers: readers.map((m) => m.user) } : null
  }
  for (let i = mine.length - 1; i >= 0; i--) {
    const readers = readBy(mine[i]!.id)
    if (readers.length > 0) return { messageId: mine[i]!.id, readers: readers.map((m) => m.user) }
  }
  return null
}
