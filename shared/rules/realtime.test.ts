import { describe, expect, expectTypeOf, it } from 'vitest'
import {
  REALTIME,
  WS_CLOSE,
  audienceFor,
  backoffDelay,
  resolveAudience,
  type Audience,
  type AudienceContext,
  type RoutedEvent,
} from './realtime.ts'

const A = '01ARZ3NDEKTSV4RRFFQ69G5FA1'
const B = '01ARZ3NDEKTSV4RRFFQ69G5FA2'
const C = '01ARZ3NDEKTSV4RRFFQ69G5FA3'
const D = '01ARZ3NDEKTSV4RRFFQ69G5FA4'
const FORMER = '01ARZ3NDEKTSV4RRFFQ69G5FA5'
const CONV = '01ARZ3NDEKTSV4RRFFQ69G5FC1'

describe('WS_CLOSE', () => {
  it('pins the close codes the client reacts to', () => {
    expect(WS_CLOSE).toEqual({ sessionEnded: 4001, blocked: 4003, tooMany: 1008, goingAway: 1001, failed: 1011 })
  })
})

describe('REALTIME', () => {
  it('pins every timer and limit the spec and the plan name', () => {
    expect(REALTIME).toEqual({
      pingMs: 25_000,
      dropMs: 60_000,
      presenceMs: 60_000,
      typingSendMs: 3_000,
      typingExpireMs: 6_000,
      typingServerMinMs: 2_000,
      backoffBaseMs: 1_000,
      backoffMaxMs: 30_000,
      connectingHiddenMs: 2_000,
      queueGiveUpMs: 120_000,
      pongWaitMs: 10_000,
      maxFrameBytes: 1024,
      maxSocketsPerUser: 10,
    })
  })

  it('keeps the constants consistent with each other', () => {
    expect(REALTIME.pingMs).toBeLessThan(REALTIME.dropMs)
    expect(REALTIME.pongWaitMs).toBeLessThan(REALTIME.pingMs)
    expect(REALTIME.typingSendMs).toBeLessThan(REALTIME.typingExpireMs)
    expect(REALTIME.typingServerMinMs).toBeLessThan(REALTIME.typingSendMs)
    expect(REALTIME.backoffBaseMs).toBeLessThan(REALTIME.backoffMaxMs)
  })
})

describe('backoffDelay', () => {
  it('doubles from 1 s to the 30 s cap at the middle of the jitter range', () => {
    const delays = [0, 1, 2, 3, 4, 5, 6].map((n) => backoffDelay(n, 0.5))
    expect(delays).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000])
  })

  it('applies -20% to +20% jitter at the ends of random', () => {
    expect(backoffDelay(0, 0)).toBe(800)
    expect(backoffDelay(0, 1)).toBe(1200)
    expect(backoffDelay(4, 1)).toBe(19_200)
    expect(backoffDelay(4, 0)).toBe(12_800)
  })

  it('never exceeds 30 s, even at the top of the jitter range and for huge attempts', () => {
    expect(backoffDelay(5, 1)).toBe(30_000)
    expect(backoffDelay(50, 1)).toBe(30_000)
    expect(backoffDelay(1_000_000, 1)).toBe(30_000)
    expect(backoffDelay(Infinity, 1)).toBe(30_000)
  })

  it('stays within bounds for 1,000 draws at every attempt', () => {
    let seed = 12345
    const random = (): number => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648
      return seed / 2_147_483_648
    }
    for (let attempt = 0; attempt < 12; attempt++) {
      const base = Math.min(30_000, 1000 * 2 ** attempt)
      for (let i = 0; i < 1000; i++) {
        const d = backoffDelay(attempt, random())
        expect(d).toBeLessThanOrEqual(30_000)
        expect(d).toBeGreaterThanOrEqual(Math.round(base * 0.8))
        expect(d).toBeLessThanOrEqual(Math.min(30_000, Math.round(base * 1.2)))
        expect(Number.isInteger(d)).toBe(true)
      }
    }
  })

  it('treats a negative, fractional or non-numeric attempt and a stray random safely', () => {
    expect(backoffDelay(-3, 0.5)).toBe(1000)
    expect(backoffDelay(NaN, 0.5)).toBe(1000)
    expect(backoffDelay(1.9, 0.5)).toBe(2000)
    expect(backoffDelay(0, -5)).toBe(800)
    expect(backoffDelay(0, 7)).toBe(1200)
    expect(backoffDelay(0, NaN)).toBe(1000)
  })
})

/** What a wire type looks like in the codebase: an `interface`, which has no index signature. */
interface MessageLike {
  id: string
  conversationId: string
  authorId: string
}

describe('audienceFor', () => {
  // Built as const values (not fresh literals in the call) so the fields routing does not read are allowed.
  const message: MessageLike = { id: 'm1', conversationId: CONV, authorId: A }
  const members: Audience = { kind: 'members', conversationId: CONV }

  it('accepts an event whose payload is an interface-declared object', () => {
    const e = { t: 'message.new', message } as const
    expect(audienceFor(e)).toEqual(members)
    // Type level: an interface value is assignable to the routed message shape.
    expectTypeOf<MessageLike>().toMatchTypeOf<{ conversationId: string }>()
    expectTypeOf(e).toMatchTypeOf<RoutedEvent>()
  })

  it('sends message events to the conversation members', () => {
    const del = { t: 'message.deleted', conversationId: CONV, id: 'm1' } as const
    const read = { t: 'read', conversationId: CONV, userId: B, messageId: 'm1' } as const
    expect(audienceFor({ t: 'message.new', message })).toEqual(members)
    expect(audienceFor({ t: 'message.edited', message })).toEqual(members)
    expect(audienceFor(del)).toEqual(members)
    expect(audienceFor({ t: 'conversation.changed', conversationId: CONV })).toEqual(members)
    expect(audienceFor(read)).toEqual(members)
  })

  it('does not exclude the author of a message (other tabs need it)', () => {
    expect(audienceFor({ t: 'message.new', message })).not.toHaveProperty('except')
  })

  it('excludes the typist from a typing event', () => {
    expect(audienceFor({ t: 'typing', conversationId: CONV, userId: B })).toEqual({
      kind: 'members',
      conversationId: CONV,
      except: B,
    })
  })

  it('sends presence by the person it is about', () => {
    const e = { t: 'presence', userId: B, online: true } as const
    expect(audienceFor(e)).toEqual({ kind: 'presence', userId: B })
  })

  it('names one person for presence and conversation.changed when the writer gives a recipient (RC.7)', () => {
    const presence = { t: 'presence', userId: B, online: false } as const
    const changed = { t: 'conversation.changed', conversationId: CONV } as const
    expect(audienceFor(presence, C)).toEqual({ kind: 'user', userId: C })
    expect(audienceFor(changed, C)).toEqual({ kind: 'user', userId: C })
    // without a recipient nothing changes
    expect(audienceFor(presence)).toEqual({ kind: 'presence', userId: B })
    expect(audienceFor(changed)).toEqual(members)
    // events that already have a wider audience ignore a recipient
    expect(audienceFor({ t: 'message.new', message }, C)).toEqual(members)
  })

  it('sends an alert change to its recipient only, and drops it without one', () => {
    const e = { t: 'alert.changed', unread: 3 } as const
    expect(audienceFor(e, C)).toEqual({ kind: 'user', userId: C })
    expect(audienceFor(e)).toBeNull()
  })

  it('sends feed.posted to everyone but the author', () => {
    expect(audienceFor({ t: 'feed.posted', authorId: A })).toEqual({ kind: 'everyone', except: A })
  })

  it('sends post.counts and comment.changed to everyone (the client ignores its own actorId)', () => {
    const counts = { t: 'post.counts', postId: 'p', likeCount: 1, commentCount: 0, actorId: A } as const
    const changed = { t: 'comment.changed', postId: 'p', actorId: A } as const
    expect(audienceFor(counts)).toEqual({ kind: 'everyone' })
    expect(audienceFor(changed)).toEqual({ kind: 'everyone' })
    const listing = { t: 'listing.changed', postId: 'p' } as const
    expect(audienceFor(listing)).toEqual({ kind: 'everyone' })
    // the actor is passed as the second argument and skipped
    expect(audienceFor(listing, A)).toEqual({ kind: 'everyone', except: A })
  })

  it('has no audience for pong (answered on the one socket) or an unknown kind', () => {
    expect(audienceFor({ t: 'pong' })).toBeNull()
    expect(audienceFor({ t: 'something.else' } as unknown as RoutedEvent)).toBeNull()
  })
})

describe('resolveAudience', () => {
  const active = [A, B, C]
  const base: AudienceContext = {
    members: (id) => (id === CONV ? active : []),
    friends: (id) => (id === A ? [B, C, D] : []),
    showsOnline: (id) => id !== D,
    connected: () => [A, B, C, D, FORMER],
    blocked: () => false,
  }
  const ctx = (over: Partial<AudienceContext> = {}): AudienceContext => ({ ...base, ...over })
  const msg: MessageLike = { id: 'm', conversationId: CONV, authorId: A }

  it('delivers message.new to the active members including the author, not a former member', () => {
    const a = audienceFor({ t: 'message.new', message: msg })!
    expect(resolveAudience(a, ctx())).toEqual([A, B, C])
    expect(resolveAudience(a, ctx())).not.toContain(FORMER)
  })

  it('delivers nothing for an unknown conversation', () => {
    expect(resolveAudience({ kind: 'members', conversationId: 'nope' }, ctx())).toEqual([])
  })

  it('excludes the typist from typing', () => {
    const a = audienceFor({ t: 'typing', conversationId: CONV, userId: B })!
    expect(resolveAudience(a, ctx())).toEqual([A, C])
  })

  it('delivers presence only to friends who have it on', () => {
    expect(resolveAudience({ kind: 'presence', userId: A }, ctx())).toEqual([B, C])
  })

  it('delivers presence to nobody when the sender has it off', () => {
    expect(resolveAudience({ kind: 'presence', userId: A }, ctx({ showsOnline: (id) => id !== A }))).toEqual([])
  })

  it('delivers a user audience to that person', () => {
    expect(resolveAudience({ kind: 'user', userId: C }, ctx())).toEqual([C])
  })

  it('delivers feed.posted to every connected person except the author', () => {
    const a = audienceFor({ t: 'feed.posted', authorId: A })!
    expect(resolveAudience(a, ctx())).toEqual([B, C, D, FORMER])
  })

  it('delivers an everyone audience to every connected person', () => {
    expect(resolveAudience({ kind: 'everyone' }, ctx())).toEqual([A, B, C, D, FORMER])
  })

  it('resolves two everyone audiences from one context (connected is a getter, not a used-up iterator)', () => {
    const live = new Set([A, B, C])
    const c = ctx({ connected: () => live.values() })
    expect(resolveAudience({ kind: 'everyone' }, c)).toEqual([A, B, C])
    expect(resolveAudience({ kind: 'everyone' }, c)).toEqual([A, B, C])
    live.add(D)
    expect(resolveAudience({ kind: 'everyone', except: A }, c)).toEqual([B, C, D])
  })

  it('gives a blocked person nothing in any audience', () => {
    const blocked = ctx({ blocked: (id) => id === B })
    expect(resolveAudience({ kind: 'members', conversationId: CONV }, blocked)).toEqual([A, C])
    expect(resolveAudience({ kind: 'presence', userId: A }, blocked)).toEqual([C])
    expect(resolveAudience({ kind: 'user', userId: B }, blocked)).toEqual([])
    expect(resolveAudience({ kind: 'everyone' }, blocked)).toEqual([A, C, D, FORMER])
  })

  it('lists each person once and keeps order', () => {
    const dup = ctx({ members: () => [A, B, A, C, B], connected: () => [D, D, A] })
    expect(resolveAudience({ kind: 'members', conversationId: CONV }, dup)).toEqual([A, B, C])
    expect(resolveAudience({ kind: 'everyone' }, dup)).toEqual([D, A])
  })
})
