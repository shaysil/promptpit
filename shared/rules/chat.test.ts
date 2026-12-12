import { describe, expect, it } from 'vitest'
import {
  CHAT_LIMITS,
  badgeCount,
  canAddMember,
  canEdit,
  canSendDirect,
  countsTowardLimit,
  directKey,
  messageHasContent,
  nextOwner,
  previewOf,
  unreadIn,
  visibleIn,
  type Period,
} from './chat.ts'

const OMAR = '01ARZ3NDEKTSV4RRFFQ69G5FAV'
const handleOf = (id: string): string | undefined => (id === OMAR ? 'omar' : undefined)

describe('CHAT_LIMITS', () => {
  it('pins the numbers the spec and the plan name', () => {
    expect(CHAT_LIMITS).toEqual({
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
    })
  })
})

describe('directKey', () => {
  it('sorts the two ids so both orders give one key', () => {
    expect(directKey('B', 'A')).toBe('A:B')
    expect(directKey('A', 'B')).toBe('A:B')
  })
})

describe('visibleIn (membership periods)', () => {
  const J1 = '2026-12-01T10:00:00.000Z'
  const L1 = '2026-12-02T10:00:00.000Z'
  const J2 = '2026-12-05T10:00:00.000Z'
  const L2 = '2026-12-06T10:00:00.000Z'
  const one: Period[] = [{ joinedAt: J1, leftAt: L1 }]
  const two: Period[] = [
    { joinedAt: J1, leftAt: L1 },
    { joinedAt: J2, leftAt: L2 },
  ]

  it.each([
    ['one millisecond before joinedAt', one, '2026-12-01T09:59:59.999Z', false],
    ['exactly at joinedAt', one, J1, true],
    ['inside the period', one, '2026-12-01T18:00:00.000Z', true],
    ['one millisecond before leftAt', one, '2026-12-02T09:59:59.999Z', true],
    ['exactly at leftAt', one, L1, false],
    ['after leftAt', one, '2026-12-03T00:00:00.000Z', false],
    ['rejoin: first period', two, '2026-12-01T12:00:00.000Z', true],
    ['rejoin: in the gap', two, '2026-12-03T12:00:00.000Z', false],
    ['rejoin: exactly at the second joinedAt', two, J2, true],
    ['rejoin: second period', two, '2026-12-05T12:00:00.000Z', true],
    ['rejoin: exactly at the second leftAt', two, L2, false],
  ] as const)('%s', (_name, periods, t, expected) => {
    expect(visibleIn(periods, t)).toBe(expected)
  })

  it('an open period (no leftAt) shows everything from joinedAt on', () => {
    const open: Period[] = [{ joinedAt: J1 }]
    expect(visibleIn(open, '2099-01-01T00:00:00.000Z')).toBe(true)
    expect(visibleIn(open, '2026-12-01T09:00:00.000Z')).toBe(false)
  })

  it('a person with no periods sees nothing', () => {
    expect(visibleIn([], J1)).toBe(false)
  })

  it('the order of the periods does not matter', () => {
    expect(visibleIn([...two].reverse(), '2026-12-05T12:00:00.000Z')).toBe(true)
    expect(visibleIn([...two].reverse(), '2026-12-03T12:00:00.000Z')).toBe(false)
  })

  it('compares instants, not strings (different offset or fraction digits)', () => {
    expect(visibleIn(one, '2026-12-01T12:00:00+02:00')).toBe(true) // 10:00:00Z = joinedAt
    expect(visibleIn(one, '2026-12-02T10:00:00Z')).toBe(false) // = leftAt, written without .000
  })

  it('an unreadable timestamp is not visible', () => {
    expect(visibleIn(one, 'nonsense')).toBe(false)
  })

  it('system lines: "added" at joinedAt is visible, the same person\'s "left" at leftAt is not', () => {
    // The server stamps the period row and its system line with the same `now`.
    expect(visibleIn(two, J1)).toBe(true) // "Omar added Maya" (first add)
    expect(visibleIn(two, L1)).toBe(false) // "Maya left"
    expect(visibleIn(two, J2)).toBe(true) // "Omar added Maya" (rejoin)
    expect(visibleIn(two, L2)).toBe(false)
  })
})

describe('canSendDirect', () => {
  it('allows friends', () => {
    expect(canSendDirect({ friends: true, otherBlocked: false })).toBeNull()
  })
  it('refuses non-friends', () => {
    expect(canSendDirect({ friends: false, otherBlocked: false })).toBe('not_friends')
  })
  it('refuses a blocked other person', () => {
    expect(canSendDirect({ friends: true, otherBlocked: true })).toBe('blocked')
  })
  it('names the block first when both apply', () => {
    expect(canSendDirect({ friends: false, otherBlocked: true })).toBe('blocked')
  })
})

describe('canEdit', () => {
  const created = '2026-12-12T10:00:00.000Z'
  const t0 = Date.parse(created)
  const m = { authorId: 'me', createdAt: created }

  it('allows the author at 0 ms and at exactly 900,000 ms', () => {
    expect(canEdit(m, 'me', t0)).toBeNull()
    expect(canEdit(m, 'me', t0 + 900_000)).toBeNull()
  })
  it('refuses at 900,001 ms with edit_window', () => {
    expect(canEdit(m, 'me', t0 + 900_001)).toBe('edit_window')
  })
  it('takes now as a Date too', () => {
    expect(canEdit(m, 'me', new Date(t0 + 900_001))).toBe('edit_window')
    expect(canEdit(m, 'me', new Date(t0 + 1000))).toBeNull()
  })
  it('refuses another person, even inside the window', () => {
    expect(canEdit(m, 'other', t0)).toBe('not_author')
  })
  it('refuses nobody-authored system lines as not_author', () => {
    expect(canEdit({ createdAt: created }, 'me', t0)).toBe('not_author')
  })
  it('refuses a deleted message', () => {
    expect(canEdit({ ...m, deletedAt: created }, 'me', t0)).toBe('deleted')
  })
  it('checks the author before anything else (no hint to a stranger)', () => {
    expect(canEdit({ ...m, deletedAt: created }, 'other', t0 + 10_000_000)).toBe('not_author')
  })
  it('a clock a little behind the server does not lock the author out', () => {
    expect(canEdit(m, 'me', t0 - 5000)).toBeNull()
  })
})

describe('countsTowardLimit', () => {
  it('counts an active, unblocked member', () => {
    expect(countsTowardLimit({})).toBe(true)
    expect(countsTowardLimit({ blocked: false })).toBe(true)
  })
  it('does not count a blocked member', () => {
    expect(countsTowardLimit({ blocked: true })).toBe(false)
  })
  it('does not count a member who left', () => {
    expect(countsTowardLimit({ leftAt: '2026-12-02T10:00:00.000Z' })).toBe(false)
  })
})

describe('canAddMember', () => {
  const base = {
    actorFriendIds: ['t1', 't2'],
    activeCount: 5,
    targetId: 't1',
    targetActive: false,
    targetBlocked: false,
  }
  it('allows adding your own friend', () => {
    expect(canAddMember(base)).toBeNull()
  })
  it('accepts a Set of friend ids', () => {
    expect(canAddMember({ ...base, actorFriendIds: new Set(['t1']) })).toBeNull()
  })
  it('refuses a person who is not your friend', () => {
    expect(canAddMember({ ...base, targetId: 'stranger' })).toBe('not_friends')
  })
  it('refuses someone already a member', () => {
    expect(canAddMember({ ...base, targetActive: true })).toBe('already_member')
  })
  it('refuses a blocked friend', () => {
    expect(canAddMember({ ...base, targetBlocked: true })).toBe('blocked')
  })
  it('refuses the 21st active member', () => {
    expect(canAddMember({ ...base, activeCount: 20 })).toBe('group_full')
  })
  it('allows the 20th', () => {
    expect(canAddMember({ ...base, activeCount: 19 })).toBeNull()
  })
  it('does not leak a block or a full group to a non-friend', () => {
    expect(canAddMember({ ...base, targetId: 'x', activeCount: 20, targetBlocked: true })).toBe('not_friends')
  })

  describe('with a blocked member in the group', () => {
    const member = (i: number, blocked = false) => ({ joinedAt: `2026-12-01T10:00:${String(i).padStart(2, '0')}Z`, blocked })
    const count = (ms: ReturnType<typeof member>[]) => ms.filter(countsTowardLimit).length

    it('20 active + 1 blocked: the blocked one does not count, so the add gives group_full only at 20', () => {
      const members = [...Array.from({ length: 20 }, (_, i) => member(i)), member(30, true)]
      expect(count(members)).toBe(20)
      expect(canAddMember({ ...base, activeCount: count(members) })).toBe('group_full')
    })
    it('19 active + 1 blocked allows the add', () => {
      const members = [...Array.from({ length: 19 }, (_, i) => member(i)), member(30, true)]
      expect(count(members)).toBe(19)
      expect(canAddMember({ ...base, activeCount: count(members) })).toBeNull()
    })
  })
})

describe('nextOwner', () => {
  it('picks the earliest joinedAt', () => {
    const r = nextOwner([
      { id: 'c', joinedAt: '2026-12-03T10:00:00.000Z' },
      { id: 'a', joinedAt: '2026-12-02T10:00:00.000Z' },
      { id: 'b', joinedAt: '2026-12-04T10:00:00.000Z' },
    ])
    expect(r?.id).toBe('a')
  })
  it('breaks a tie by id', () => {
    const t = '2026-12-02T10:00:00.000Z'
    expect(nextOwner([{ id: 'b', joinedAt: t }, { id: 'a', joinedAt: t }])?.id).toBe('a')
  })
  it('compares instants, not strings', () => {
    const r = nextOwner([
      { id: 'a', joinedAt: '2026-12-02T12:00:00+02:00' }, // 10:00Z
      { id: 'b', joinedAt: '2026-12-02T09:00:00Z' },
    ])
    expect(r?.id).toBe('b')
  })
  it('skips members who left or are blocked', () => {
    const r = nextOwner([
      { id: 'a', joinedAt: '2026-12-01T10:00:00.000Z', leftAt: '2026-12-02T10:00:00.000Z' },
      { id: 'b', joinedAt: '2026-12-02T10:00:00.000Z', blocked: true },
      { id: 'c', joinedAt: '2026-12-03T10:00:00.000Z' },
    ])
    expect(r?.id).toBe('c')
  })
  it('returns undefined when nobody is left', () => {
    expect(nextOwner([])).toBeUndefined()
  })
  it('does not change its input', () => {
    const input = [
      { id: 'b', joinedAt: '2026-12-03T10:00:00.000Z' },
      { id: 'a', joinedAt: '2026-12-02T10:00:00.000Z' },
    ]
    nextOwner(input)
    expect(input.map((x) => x.id)).toEqual(['b', 'a'])
  })
})

describe('unreadIn', () => {
  const msg = (id: string, authorId: string | undefined, extra: object = {}) => ({ id, authorId, ...extra })

  it('counts messages after the last read id', () => {
    const ms = [msg('01', 'o'), msg('02', 'o'), msg('03', 'o')]
    expect(unreadIn(ms, 'me', '01')).toBe(2)
  })
  it('counts everything when nothing is read yet', () => {
    expect(unreadIn([msg('01', 'o'), msg('02', 'o')], 'me')).toBe(2)
  })
  it('ignores my own messages', () => {
    expect(unreadIn([msg('01', 'me'), msg('02', 'o')], 'me')).toBe(1)
  })
  it('ignores deleted messages', () => {
    expect(unreadIn([msg('01', 'o', { deletedAt: 'x' }), msg('02', 'o')], 'me')).toBe(1)
  })
  it('ignores system lines', () => {
    expect(unreadIn([msg('01', undefined), msg('02', 'o')], 'me')).toBe(1)
  })
  it('does not count the last read message itself', () => {
    expect(unreadIn([msg('02', 'o')], 'me', '02')).toBe(0)
  })
  it('is 0 for no messages', () => {
    expect(unreadIn([], 'me', '01')).toBe(0)
  })
})

describe('badgeCount', () => {
  it('counts conversations with unread messages, not messages', () => {
    expect(badgeCount([{ unread: 5, muted: false }, { unread: 1, muted: false }])).toBe(2)
  })
  it('does not count a muted conversation with 3 unread', () => {
    expect(badgeCount([{ unread: 3, muted: true }, { unread: 1, muted: false }])).toBe(1)
  })
  it('does not count a read conversation', () => {
    expect(badgeCount([{ unread: 0, muted: false }])).toBe(0)
  })
  it('accepts the list flag (boolean) as well as a number', () => {
    expect(badgeCount([{ unread: true, muted: false }, { unread: false, muted: false }])).toBe(1)
  })
  it('is 0 for no rows', () => {
    expect(badgeCount([])).toBe(0)
  })
})

describe('messageHasContent', () => {
  it('is true for text, code, images or a shared post', () => {
    expect(messageHasContent({ body: 'hi' })).toBe(true)
    expect(messageHasContent({ code: { text: 'x' } })).toBe(true)
    expect(messageHasContent({ images: [{ mediaId: 'a' }] })).toBe(true)
    expect(messageHasContent({ sharedPostId: 'p' })).toBe(true)
  })
  it('is false for nothing, blank text, blank code or an empty image list', () => {
    expect(messageHasContent({})).toBe(false)
    expect(messageHasContent({ body: '   \n ' })).toBe(false)
    expect(messageHasContent({ code: { text: '  ' } })).toBe(false)
    expect(messageHasContent({ images: [] })).toBe(false)
  })
})

describe('previewOf', () => {
  it('shows a mention token as @handle', () => {
    expect(previewOf({ body: `hi <@${OMAR}> look` }, handleOf)).toEqual({
      key: 'chat.preview.text',
      text: 'hi @omar look',
    })
  })
  it('collapses line breaks and runs of spaces', () => {
    expect(previewOf({ body: ' a\n\n  b ' }, handleOf)).toEqual({ key: 'chat.preview.text', text: 'a b' })
  })
  it('says Photo for images without text', () => {
    expect(previewOf({ images: [{ mediaId: 'a' }] }, handleOf)).toEqual({ key: 'chat.preview.photo' })
    expect(previewOf({ body: '  ', images: [{ mediaId: 'a' }] }, handleOf)).toEqual({ key: 'chat.preview.photo' })
  })
  it('shows the text when images come with text', () => {
    expect(previewOf({ body: 'look', images: [{ mediaId: 'a' }] }, handleOf)).toEqual({
      key: 'chat.preview.text',
      text: 'look',
    })
  })
  it('says Code for code without text or images', () => {
    expect(previewOf({ code: { text: 'x' } }, handleOf)).toEqual({ key: 'chat.preview.code' })
  })
  it('says Photo before Code when both come without text', () => {
    expect(previewOf({ code: { text: 'x' }, images: [{ mediaId: 'a' }] }, handleOf)).toEqual({
      key: 'chat.preview.photo',
    })
  })
  it('says Shared a post for a bare shared post', () => {
    expect(previewOf({ sharedPostId: 'p' }, handleOf)).toEqual({ key: 'chat.preview.sharedPost' })
  })
  it('says Message deleted for a deleted message, whatever it held', () => {
    expect(previewOf({ body: 'secret', deletedAt: 'x' }, handleOf)).toEqual({ key: 'chat.preview.deleted' })
  })
  it('gives a system line its own key', () => {
    expect(previewOf({ system: { kind: 'left' } }, handleOf)).toEqual({ key: 'chat.preview.system' })
  })
})
