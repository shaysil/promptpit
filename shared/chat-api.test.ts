import { describe, expect, expectTypeOf, it } from 'vitest'
import { newId } from './domain/ids.ts'
import type { Message, MessageImageView, User } from './domain/types.ts'
import {
  addMemberSchema,
  CHAT_ROUTES,
  conversationsQuerySchema,
  directMessageSchema,
  directQuerySchema,
  editMessageSchema,
  messagesQuerySchema,
  messageWireSchema,
  newGroupSchema,
  privacyPrefsSchema,
  readSchema,
  renameSchema,
  sendMessageSchema,
  type ConversationRowWire,
  type ConversationWire,
  type MessageWire,
} from './chat-api.ts'
import { CHAT_LIMITS } from './rules/chat.ts'

const clientId = () => newId()
const x = (n: number) => 'x'.repeat(n)
const emoji = (n: number) => '😀'.repeat(n) // one code point, two UTF-16 units
const send = (over: Record<string, unknown> = {}) => ({ clientId: clientId(), body: 'hello', ...over })
const ok = (input: unknown) => sendMessageSchema.safeParse(input).success

describe('sendMessageSchema', () => {
  it('accepts each part alone: text, code, images, a shared post', () => {
    expect(ok(send())).toBe(true)
    expect(ok(send({ body: undefined, code: { text: 'const a = 1' } }))).toBe(true)
    expect(ok(send({ body: undefined, images: [{ mediaId: 'm1' }] }))).toBe(true)
    expect(ok(send({ body: undefined, sharedPostId: 'p1' }))).toBe(true)
  })

  it('accepts all parts together, with a code label', () => {
    expect(
      ok(send({ code: { text: 'x', label: 'Prompt' }, images: [{ mediaId: 'm1' }, { mediaId: 'm2' }], sharedPostId: 'p1' })),
    ).toBe(true)
  })

  it('rejects a message with nothing in it', () => {
    const empty = sendMessageSchema.safeParse({ clientId: clientId() })
    expect(empty.success).toBe(false)
    if (!empty.success) expect(empty.error.issues[0]?.message).toBe('message_empty')
    expect(ok(send({ body: '' }))).toBe(false)
    expect(ok(send({ body: '   \n ' }))).toBe(false)
    expect(ok(send({ body: undefined, code: { text: '  \n' } }))).toBe(false)
    expect(ok(send({ body: undefined, images: [] }))).toBe(false)
  })

  it('drops a blank text or code next to real content, and trims the text', () => {
    expect(sendMessageSchema.parse(send({ body: '  hi  ', code: { text: '  ' } }))).toMatchObject({ body: 'hi' })
    const parsed = sendMessageSchema.parse(send({ body: '  ', code: { text: '  a\n  b', label: ' L ' } }))
    expect(parsed).not.toHaveProperty('body')
    expect(parsed.code).toEqual({ text: '  a\n  b', label: 'L' })
    expect(sendMessageSchema.parse(send({ code: { text: 'a', label: '  ' } })).code).toEqual({ text: 'a' })
  })

  it('needs a ULID clientId', () => {
    expect(ok({ body: 'x' })).toBe(false)
    expect(ok(send({ clientId: 'not-a-ulid' }))).toBe(false)
    expect(ok(send({ clientId: clientId().toLowerCase() }))).toBe(false)
    expect(ok(send({ clientId: clientId() + 'A' }))).toBe(false)
  })

  it(`limits the text to ${CHAT_LIMITS.bodyMax} characters, counted as code points`, () => {
    expect(ok(send({ body: x(4000) }))).toBe(true)
    expect(ok(send({ body: x(4001) }))).toBe(false)
    expect(ok(send({ body: emoji(4000) }))).toBe(true)
    expect(ok(send({ body: emoji(4001) }))).toBe(false)
  })

  it(`limits the code to ${CHAT_LIMITS.codeMax} characters and the label to ${CHAT_LIMITS.codeLabelMax}`, () => {
    expect(ok(send({ code: { text: x(20_000) } }))).toBe(true)
    expect(ok(send({ code: { text: x(20_001) } }))).toBe(false)
    expect(ok(send({ code: { text: 'a', label: x(30) } }))).toBe(true)
    expect(ok(send({ code: { text: 'a', label: x(31) } }))).toBe(false)
  })

  it('takes 1 to 4 different images', () => {
    const images = (n: number) => Array.from({ length: n }, (_, i) => ({ mediaId: `m${i}` }))
    expect(ok(send({ images: images(4) }))).toBe(true)
    expect(ok(send({ images: images(5) }))).toBe(false)
    expect(ok(send({ images: [{ mediaId: 'm1' }, { mediaId: 'm1' }] }))).toBe(false)
    expect(ok(send({ images: [{ mediaId: 'm1', alt: 'no alt in chat' }] }))).toBe(false)
  })

  it('refuses unknown fields', () => {
    expect(ok(send({ authorId: 'u1' }))).toBe(false)
    expect(ok(send({ code: { text: 'a', lang: 'ts' } }))).toBe(false)
  })
})

describe('directMessageSchema, addMemberSchema, editMessageSchema', () => {
  it('directMessageSchema is the send fields plus the other person', () => {
    expect(directMessageSchema.safeParse({ ...send(), userId: 'u2' }).success).toBe(true)
    expect(directMessageSchema.safeParse(send()).success).toBe(false)
    expect(directMessageSchema.safeParse({ clientId: clientId(), userId: 'u2' }).success).toBe(false)
  })

  it('editMessageSchema: a blank text or blank code is a request to remove it, not an error', () => {
    expect(editMessageSchema.parse({ body: '   \n ' })).toEqual({ body: '' })
    expect(editMessageSchema.parse({ body: '' })).toEqual({ body: '' })
    expect(editMessageSchema.parse({ code: { text: '  \n' } })).toEqual({ code: { text: '  \n' } })
    expect(editMessageSchema.parse({ body: '', code: { text: '' } })).toEqual({ body: '', code: { text: '' } })
  })

  it('addMemberSchema takes one userId', () => {
    expect(addMemberSchema.safeParse({ userId: 'u2' }).success).toBe(true)
    expect(addMemberSchema.safeParse({ userId: '' }).success).toBe(false)
    expect(addMemberSchema.safeParse({ userId: 'u2', role: 'owner' }).success).toBe(false)
  })

  it('editMessageSchema takes text and/or code, never images, and needs one of them', () => {
    expect(editMessageSchema.safeParse({ body: 'new' }).success).toBe(true)
    expect(editMessageSchema.safeParse({ code: { text: 'a' } }).success).toBe(true)
    expect(editMessageSchema.safeParse({ body: x(4001) }).success).toBe(false)
    expect(editMessageSchema.safeParse({}).success).toBe(false)
    expect(editMessageSchema.safeParse({ images: [{ mediaId: 'm1' }] }).success).toBe(false)
  })
})

describe('newGroupSchema', () => {
  const ids = (n: number) => Array.from({ length: n }, (_, i) => `u${i}`)
  const group = (over: Record<string, unknown> = {}) => ({ name: 'Project X', memberIds: ids(2), ...over })
  const okGroup = (input: unknown) => newGroupSchema.safeParse(input).success

  it('needs a name of 1 to 60 characters and at least 2 friends', () => {
    expect(okGroup(group())).toBe(true)
    expect(okGroup(group({ name: x(60) }))).toBe(true)
    expect(okGroup(group({ name: x(61) }))).toBe(false)
    expect(okGroup(group({ name: '   ' }))).toBe(false)
    expect(okGroup(group({ memberIds: ids(1) }))).toBe(false)
    expect(okGroup(group({ memberIds: [] }))).toBe(false)
  })

  it('allows 19 friends (the creator is the 20th) and not 20', () => {
    expect(okGroup(group({ memberIds: ids(19) }))).toBe(true)
    expect(okGroup(group({ memberIds: ids(20) }))).toBe(false)
  })

  it('refuses the same person twice and trims the name', () => {
    expect(okGroup(group({ memberIds: ['u1', 'u1'] }))).toBe(false)
    expect(newGroupSchema.parse(group({ name: '  Project X ' })).name).toBe('Project X')
  })
})

describe('renameSchema, readSchema, privacyPrefsSchema', () => {
  it('check their one field each', () => {
    expect(renameSchema.parse({ name: ' New ' })).toEqual({ name: 'New' })
    expect(renameSchema.safeParse({ name: x(61) }).success).toBe(false)
    expect(renameSchema.safeParse({}).success).toBe(false)
    expect(readSchema.safeParse({ messageId: newId() }).success).toBe(true)
    expect(readSchema.safeParse({ messageId: '' }).success).toBe(false)
    expect(readSchema.safeParse({ messageId: 'm', extra: 1 }).success).toBe(false)
    expect(privacyPrefsSchema.safeParse({ showOnline: false }).success).toBe(true)
    expect(privacyPrefsSchema.safeParse({ showOnline: 'no' }).success).toBe(false)
    expect(privacyPrefsSchema.safeParse({}).success).toBe(false)
  })
})

describe('query schemas', () => {
  it('conversationsQuerySchema takes an optional cursor', () => {
    expect(conversationsQuerySchema.parse({})).toEqual({})
    expect(conversationsQuerySchema.parse({ cursor: 'abc' })).toEqual({ cursor: 'abc' })
    expect(conversationsQuerySchema.safeParse({ cursor: x(301) }).success).toBe(false)
    expect(conversationsQuerySchema.safeParse({ limit: '5' }).success).toBe(false)
  })

  it('messagesQuerySchema takes before or after, not both', () => {
    expect(messagesQuerySchema.parse({})).toEqual({})
    expect(messagesQuerySchema.parse({ before: 'm9' })).toEqual({ before: 'm9' })
    expect(messagesQuerySchema.parse({ after: 'm1' })).toEqual({ after: 'm1' })
    expect(messagesQuerySchema.safeParse({ before: 'm9', after: 'm1' }).success).toBe(false)
    expect(messagesQuerySchema.safeParse({ before: '' }).success).toBe(false)
  })

  it('directQuerySchema needs userId', () => {
    expect(directQuerySchema.parse({ userId: 'u2' })).toEqual({ userId: 'u2' })
    expect(directQuerySchema.safeParse({}).success).toBe(false)
  })
})

describe('CHAT_ROUTES', () => {
  it('builds the paths under /api/data and encodes ids', () => {
    expect(CHAT_ROUTES.conversations()).toBe('/api/data/conversations')
    expect(CHAT_ROUTES.conversations('a b')).toBe('/api/data/conversations?cursor=a+b')
    expect(CHAT_ROUTES.unread()).toBe('/api/data/conversations/unread')
    expect(CHAT_ROUTES.direct('u 1')).toBe('/api/data/conversations/direct?userId=u+1')
    expect(CHAT_ROUTES.directMessages()).toBe('/api/data/conversations/direct/messages')
    expect(CHAT_ROUTES.conversation('c/1')).toBe('/api/data/conversations/c%2F1')
    expect(CHAT_ROUTES.members('c1')).toBe('/api/data/conversations/c1/members')
    expect(CHAT_ROUTES.member('c1', 'u/2')).toBe('/api/data/conversations/c1/members/u%2F2')
    expect(CHAT_ROUTES.mute('c1')).toBe('/api/data/conversations/c1/mute')
    expect(CHAT_ROUTES.messages('c1')).toBe('/api/data/conversations/c1/messages')
    expect(CHAT_ROUTES.messages('c1', { before: 'm9' })).toBe('/api/data/conversations/c1/messages?before=m9')
    expect(CHAT_ROUTES.messages('c1', { after: 'm1' })).toBe('/api/data/conversations/c1/messages?after=m1')
    expect(CHAT_ROUTES.read('c1')).toBe('/api/data/conversations/c1/read')
    expect(CHAT_ROUTES.message('m 1')).toBe('/api/data/messages/m%201')
    expect(CHAT_ROUTES.presence()).toBe('/api/data/presence')
    expect(CHAT_ROUTES.privacyPrefs()).toBe('/api/data/prefs/privacy')
  })
})

describe('messageWireSchema', () => {
  const user: User = { id: 'u1', handle: 'omar', displayName: 'Omar', role: 'member', locale: 'en', createdAt: '2026-12-01T10:00:00.000Z' }
  const wire = (over: Record<string, unknown> = {}) => ({
    id: newId(),
    conversationId: 'c1',
    authorId: 'u1',
    clientId: newId(),
    body: 'hi',
    images: [],
    createdAt: '2026-12-01T10:00:00.000Z',
    ...over,
  })
  const parses = (input: unknown) => messageWireSchema.safeParse(input).success

  it('accepts a text message, code, images, a system line and a deleted message', () => {
    expect(parses(wire())).toBe(true)
    expect(parses(wire({ body: undefined, code: { text: 'a', label: 'TS' } }))).toBe(true)
    expect(parses(wire({ images: [{ mediaId: 'm1', width: 8, height: 6, mime: 'image/webp' }] }))).toBe(true)
    expect(parses(wire({ authorId: undefined, body: undefined, system: { kind: 'added', actorId: 'u1', targetIds: ['u2'] } }))).toBe(true)
    expect(parses(wire({ body: undefined, deletedAt: '2026-12-01T10:05:00.000Z' }))).toBe(true)
  })

  it('accepts a shared post, available or not', () => {
    expect(parses(wire({ sharedPost: { id: 'p1', available: false } }))).toBe(true)
    expect(
      parses(wire({ sharedPost: { id: 'p1', available: true, author: user, kind: 'prompt', firstLine: 'Write a haiku' } })),
    ).toBe(true)
    expect(parses(wire({ sharedPost: { id: 'p1', available: true } }))).toBe(false)
  })

  it('accepts a shared code post', () => {
    expect(
      parses(wire({ sharedPost: { id: 'p1', available: true, author: user, kind: 'code', firstLine: 'const a = 1' } })),
    ).toBe(true)
  })

  it('a message image has no description: the type has no alt', () => {
    expectTypeOf<MessageImageView>().not.toHaveProperty('alt')
    expectTypeOf<Message['images']>().toEqualTypeOf<MessageImageView[] | undefined>()
  })

  it('rejects a missing field, a wrong type and an unknown system kind', () => {
    expect(parses({ ...wire(), id: undefined })).toBe(false)
    expect(parses(wire({ images: undefined }))).toBe(false)
    expect(parses(wire({ createdAt: 5 }))).toBe(false)
    expect(parses(wire({ system: { kind: 'exploded', actorId: 'u1' } }))).toBe(false)
    expect(parses(wire({ images: [{ mediaId: 'm1', width: 8, height: 6, mime: 'image/png' }] }))).toBe(false)
  })

  it('keeps types in step: a parsed message is a MessageWire, a row has a previewable payload', () => {
    const parsed: MessageWire = messageWireSchema.parse(wire())
    expect(parsed.images).toEqual([])
    const row: ConversationRowWire = {
      id: 'c1',
      kind: 'group',
      name: 'Project X',
      avatars: [],
      preview: { key: 'chat.preview.system', system: { kind: 'created', actorId: 'u1' }, users: [user] },
      unread: 0,
      muted: false,
    }
    expect(row.preview.system?.kind).toBe('created')
    expect(row.preview.users?.[0]?.displayName).toBe('Omar')
  })

  it('a conversation lists every member with their profile, former members included', () => {
    const former = { ...user, id: 'u2', handle: 'maya', displayName: 'Maya' }
    const conversation: ConversationWire = {
      id: 'c1',
      kind: 'group',
      name: 'Project X',
      avatars: [former, user],
      preview: { key: 'chat.preview.text', text: 'hi' },
      unread: 0,
      muted: false,
      members: [
        { userId: 'u1', user, role: 'owner', active: true, blocked: false },
        { userId: 'u2', user: former, role: 'member', active: false, blocked: false, lastReadMessageId: 'm1' },
      ],
      myRole: 'owner',
    }
    expect(conversation.members.map((m) => m.user.displayName)).toEqual(['Omar', 'Maya'])
  })
})
