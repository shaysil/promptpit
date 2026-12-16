import { describe, expect, expectTypeOf, it } from 'vitest'
import { audienceFor, type RoutedEvent } from '../rules/realtime.ts'
import { clientFrameSchema, serverEventSchema, type ClientFrame, type ServerEvent } from './events.ts'

const message = {
  id: 'm1',
  conversationId: 'c1',
  authorId: 'u1',
  clientId: 'k1',
  body: 'hi',
  images: [],
  createdAt: '2026-12-01T10:00:00.000Z',
}

/** One valid example of each server event. */
const examples: Record<ServerEvent['t'], unknown> = {
  'message.new': { t: 'message.new', message },
  'message.edited': { t: 'message.edited', message },
  'message.deleted': { t: 'message.deleted', conversationId: 'c1', id: 'm1' },
  'conversation.changed': { t: 'conversation.changed', conversationId: 'c1' },
  read: { t: 'read', conversationId: 'c1', userId: 'u1', messageId: 'm1' },
  typing: { t: 'typing', conversationId: 'c1', userId: 'u1' },
  presence: { t: 'presence', userId: 'u1', online: true },
  'alert.changed': { t: 'alert.changed', unread: 3 },
  'feed.posted': { t: 'feed.posted', authorId: 'u1' },
  'post.counts': { t: 'post.counts', postId: 'p1', likeCount: 2, commentCount: 1, actorId: 'u1' },
  'comment.changed': { t: 'comment.changed', postId: 'p1', actorId: 'u1' },
  'listing.changed': { t: 'listing.changed', postId: 'p1' },
  pong: { t: 'pong' },
}

describe('serverEventSchema', () => {
  it.each(Object.entries(examples))('accepts %s', (_t, event) => {
    expect(serverEventSchema.safeParse(event).success).toBe(true)
  })

  it('rejects an unknown or missing t', () => {
    expect(serverEventSchema.safeParse({ t: 'message.exploded' }).success).toBe(false)
    expect(serverEventSchema.safeParse({ message }).success).toBe(false)
    expect(serverEventSchema.safeParse({ t: 5 }).success).toBe(false)
    expect(serverEventSchema.safeParse('pong').success).toBe(false)
    expect(serverEventSchema.safeParse(null).success).toBe(false)
  })

  it('rejects an event with a missing or mistyped field', () => {
    expect(serverEventSchema.safeParse({ t: 'message.new' }).success).toBe(false)
    expect(serverEventSchema.safeParse({ t: 'message.new', message: { ...message, images: undefined } }).success).toBe(false)
    expect(serverEventSchema.safeParse({ t: 'read', conversationId: 'c1', userId: 'u1' }).success).toBe(false)
    expect(serverEventSchema.safeParse({ t: 'presence', userId: 'u1', online: 'yes' }).success).toBe(false)
    expect(serverEventSchema.safeParse({ t: 'alert.changed', unread: -1 }).success).toBe(false)
    expect(serverEventSchema.safeParse({ t: 'alert.changed', unread: 1.5 }).success).toBe(false)
    expect(serverEventSchema.safeParse({ t: 'post.counts', postId: 'p1', likeCount: 2, commentCount: 1 }).success).toBe(false)
    expect(serverEventSchema.safeParse({ t: 'post.counts', postId: 'p1', likeCount: -1, commentCount: 1, actorId: 'u1' }).success).toBe(false)
    expect(serverEventSchema.safeParse({ t: 'comment.changed', postId: 'p1' }).success).toBe(false)
    expect(serverEventSchema.safeParse({ t: 'listing.changed' }).success).toBe(false)
  })

  it('ignores fields a newer server adds, so an old client keeps working', () => {
    const parsed = serverEventSchema.parse({ t: 'typing', conversationId: 'c1', userId: 'u1', since: 5 })
    expect(parsed).toEqual({ t: 'typing', conversationId: 'c1', userId: 'u1' })
  })

  it('narrows on t', () => {
    const e: ServerEvent = serverEventSchema.parse(examples['message.deleted'])
    if (e.t === 'message.deleted') expect(e.id).toBe('m1')
    else throw new Error('wrong event')
  })
})

describe('clientFrameSchema', () => {
  it('accepts typing and ping', () => {
    expect(clientFrameSchema.parse({ t: 'typing', conversationId: 'c1' })).toEqual({ t: 'typing', conversationId: 'c1' })
    expect(clientFrameSchema.parse({ t: 'ping' })).toEqual({ t: 'ping' })
  })

  it('rejects an unknown t, a missing field, extra fields and non-objects', () => {
    expect(clientFrameSchema.safeParse({ t: 'message.new', message }).success).toBe(false)
    expect(clientFrameSchema.safeParse({ t: 'pong' }).success).toBe(false)
    expect(clientFrameSchema.safeParse({ t: 'typing' }).success).toBe(false)
    expect(clientFrameSchema.safeParse({ t: 'typing', conversationId: '' }).success).toBe(false)
    expect(clientFrameSchema.safeParse({ t: 'typing', conversationId: 'c1', userId: 'someone-else' }).success).toBe(false)
    expect(clientFrameSchema.safeParse({ t: 'ping', extra: 1 }).success).toBe(false)
    expect(clientFrameSchema.safeParse([]).success).toBe(false)
    expect(clientFrameSchema.safeParse('ping').success).toBe(false)
  })
})

describe('routing a ServerEvent (type level)', () => {
  it('every ServerEvent is accepted by audienceFor, and the router names every server event', () => {
    const e = serverEventSchema.parse(examples['message.new'])
    expect(audienceFor(e)).toEqual({ kind: 'members', conversationId: 'c1' })
    expectTypeOf<ServerEvent>().toExtend<RoutedEvent>()
    expectTypeOf<ServerEvent['t']>().toEqualTypeOf<RoutedEvent['t']>()
    expectTypeOf<ClientFrame['t']>().toEqualTypeOf<'typing' | 'ping'>()
  })

  it('routes each example the same as a hand-written event', () => {
    for (const event of Object.values(examples)) {
      const parsed = serverEventSchema.parse(event)
      const audience = audienceFor(parsed, 'u9')
      if (parsed.t === 'pong') expect(audience).toBeNull()
      else expect(audience).not.toBeNull()
    }
  })
})

describe('post.counts reactions (UX-spec §9.1)', () => {
  const base = { t: 'post.counts', postId: 'p1', likeCount: 2, commentCount: 1, actorId: 'u1' }
  it('parses without reactions, with up to 3, and refuses 4 or an unknown one', () => {
    expect(serverEventSchema.safeParse(base).success).toBe(true)
    expect(serverEventSchema.safeParse({ ...base, reactions: ['fire', 'wow', 'laugh'] }).success).toBe(true)
    expect(serverEventSchema.safeParse({ ...base, reactions: [] }).success).toBe(true)
    expect(serverEventSchema.safeParse({ ...base, reactions: ['fire', 'wow', 'laugh', 'insight'] }).success).toBe(false)
    expect(serverEventSchema.safeParse({ ...base, reactions: ['love'] }).success).toBe(false)
  })
})
