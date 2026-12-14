// The pure part of the thread (RC-spec §4): day labels, grouping by sender and by day, and who has seen what.
import { describe, expect, it } from 'vitest'
import type { MemberWire, MessageWire } from '@shared/chat-api.ts'
import type { User } from '@/data/types'
import { OTHER } from '@/data/http/test-server'
import { buildRows, dayKey, dayKind, receiptFor } from './thread-model'

const NOW = new Date(2026, 11, 14, 15, 0, 0) // 14 December 2026, local time
const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).toISOString()

const message = (id: string, authorId: string | undefined, createdAt: string, extra: Partial<MessageWire> = {}): MessageWire => ({
  id,
  conversationId: 'c1',
  authorId,
  clientId: id,
  body: id,
  images: [],
  createdAt,
  ...extra,
})

describe('dayKind', () => {
  it('names today and yesterday by the local day, and any other day by its date', () => {
    expect(dayKind(at(14, 0, 1), NOW)).toBe('today')
    expect(dayKind(at(14, 23, 59), NOW)).toBe('today')
    expect(dayKind(at(13, 23, 59), NOW)).toBe('yesterday')
    expect(dayKind(at(13, 0, 0), NOW)).toBe('yesterday')
    expect(dayKind(at(12, 23, 59), NOW)).toBe('date')
  })
  it('keys two times of one local day alike', () => {
    expect(dayKey(at(14, 1))).toBe(dayKey(at(14, 22)))
    expect(dayKey(at(14, 1))).not.toBe(dayKey(at(13, 22)))
  })
})

describe('buildRows', () => {
  it('puts a day separator before the first message of each day', () => {
    const rows = buildRows([message('a', 'me', at(13, 9)), message('b', 'me', at(13, 10)), message('c', 'u2', at(14, 8))], 'me', 'direct')
    expect(rows.map((r) => r.type)).toEqual(['day', 'message', 'message', 'day', 'message'])
  })

  it('groups a run of one sender, and shows the name of the others only in a group chat', () => {
    const list = [message('a', 'u2', at(14, 9)), message('b', 'u2', at(14, 10)), message('c', 'me', at(14, 11)), message('d', 'u3', at(14, 12))]
    const messages = (kind: 'direct' | 'group') => buildRows(list, 'me', kind).flatMap((r) => (r.type === 'message' ? [r] : []))
    const group = messages('group')
    expect(group.map((r) => [r.first, r.last, r.showName, r.own])).toEqual([
      [true, false, true, false],
      [false, true, false, false],
      [true, true, false, true],
      [true, true, true, false],
    ])
    expect(messages('direct').map((r) => r.showName)).toEqual([false, false, false, false])
  })

  it('breaks a run at midnight and at a system line, which stands alone', () => {
    const rows = buildRows(
      [
        message('a', 'u2', at(13, 23, 50)),
        message('b', 'u2', at(14, 0, 10)),
        message('s', undefined, at(14, 0, 20), { body: undefined, system: { kind: 'left', actorId: 'u3' } }),
        message('c', 'u2', at(14, 0, 30)),
      ],
      'me',
      'group',
    )
    expect(rows.map((r) => r.type)).toEqual(['day', 'message', 'day', 'message', 'system', 'message'])
    const last = rows.at(-1)
    expect(last?.type === 'message' && last.first).toBe(true)
  })

  it('keeps a message of a deleted account (no author) with the others, not as own', () => {
    const rows = buildRows([message('a', undefined, at(14, 9))], 'me', 'group')
    const row = rows[1]
    expect(row?.type === 'message' && row.own).toBe(false)
  })
})

describe('receiptFor', () => {
  const person = (id: string): User => ({ ...OTHER, id, handle: id, displayName: id.toUpperCase() })
  const member = (id: string, lastReadMessageId?: string, extra: Partial<MemberWire> = {}): MemberWire => ({
    userId: id,
    user: person(id),
    role: 'member',
    active: true,
    blocked: false,
    ...(lastReadMessageId ? { lastReadMessageId } : {}),
    ...extra,
  })
  const mine = (id: string) => message(id, 'me', at(14, 9))

  it('a direct chat: under the newest of my messages the other person has read', () => {
    const list = [mine('01'), mine('02'), message('03', 'u2', at(14, 10)), mine('04')]
    const r = receiptFor(list, 'me', [member('me'), member('u2', '02')], 'direct')
    expect(r?.messageId).toBe('02')
    expect(r?.readers.map((u) => u.id)).toEqual(['u2'])
  })

  it('a direct chat: nothing when the other person has read none of mine', () => {
    expect(receiptFor([mine('05')], 'me', [member('me'), member('u2', '04')], 'direct')).toBeNull()
    expect(receiptFor([mine('05')], 'me', [member('me'), member('u2')], 'direct')).toBeNull()
  })

  it('a group: under my newest message, with the members who have read it', () => {
    const list = [mine('01'), mine('02')]
    const members = [member('me'), member('u2', '02'), member('u3', '01'), member('u4', '02'), member('u5', '03', { active: false })]
    const r = receiptFor(list, 'me', members, 'group')
    expect(r?.messageId).toBe('02')
    expect(r?.readers.map((u) => u.id)).toEqual(['u2', 'u4'])
  })

  it('a group: nothing while nobody has read my newest message', () => {
    expect(receiptFor([mine('02')], 'me', [member('me'), member('u2', '01')], 'group')).toBeNull()
  })

  it('skips sends that wait, fail or were deleted', () => {
    const list = [mine('01'), { ...mine('02'), pending: 'sending' as const }, { ...mine('03'), deletedAt: at(14, 9) }]
    const r = receiptFor(list, 'me', [member('me'), member('u2', '09')], 'direct')
    expect(r?.messageId).toBe('01')
  })
})
