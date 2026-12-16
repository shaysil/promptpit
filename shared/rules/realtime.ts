// Realtime rules (RC-spec, the socket section and §8): the timer constants, the reconnect backoff and the routing of each server
// event to the people who receive it. Pure: no I/O, no clock, no `Math.random` (callers pass `random`). The hub
// (`server/realtime.ts`) supplies the lookups in `AudienceContext`; this file decides only WHO, never delivers.
import type { ID } from '../domain/types.ts'

export const REALTIME = {
  /** The client JSON `ping` and the server protocol ping both run at this interval. */
  pingMs: 25_000,
  /** The server drops a socket silent for this long. */
  dropMs: 60_000,
  /** A person counts as online while a socket has been live within this window. There is no presence refresh frame (RC ruling 3). */
  presenceMs: 60_000,
  /** The client sends `typing` at most this often. */
  typingSendMs: 3_000,
  /** A typing indicator disappears this long after the last one. */
  typingExpireMs: 6_000,
  /** The server ignores a `typing` frame sooner than this after the last one from the same person and conversation. */
  typingServerMinMs: 2_000,
  backoffBaseMs: 1_000,
  backoffMaxMs: 30_000,
  /** "Connecting..." is hidden for this long. */
  connectingHiddenMs: 2_000,
  /** A queued send shows "Not sent - Retry" after this long. */
  queueGiveUpMs: 120_000,
  /** The client treats the link as dead when no `pong` arrives this long after a `ping`. */
  pongWaitMs: 10_000,
  maxFrameBytes: 1024,
  maxSocketsPerUser: 10,
} as const

/**
 * The codes the server closes a live connection with. The client stops reconnecting on 4001 and 4003 and refetches the
 * session.
 */
export const WS_CLOSE = {
  /** The session ended: sign-out, password change, admin reset, or the session's `expiresAt` was reached. */
  sessionEnded: 4001,
  /** The person was blocked. */
  blocked: 4003,
  /** Too many connections for one person (`REALTIME.maxSocketsPerUser`). */
  tooMany: 1008,
  /** The server is shutting down. */
  goingAway: 1001,
  /** A write to the connection failed. */
  failed: 1011,
} as const

const clamp01 = (r: number): number => (Number.isNaN(r) ? 0.5 : Math.min(1, Math.max(0, r)))

/**
 * The wait before reconnect attempt `attempt` (0 is the first retry): 1 s doubling to 30 s, then +/-20% jitter from
 * `random` in [0, 1], and never above 30 s. `random` is injected so the schedule is testable; an out-of-range
 * `random` is clamped and a negative or non-numeric `attempt` counts as 0.
 */
export function backoffDelay(attempt: number, random: number): number {
  const n = Number.isNaN(attempt) ? 0 : Math.max(0, Math.floor(attempt))
  const base = Math.min(REALTIME.backoffMaxMs, REALTIME.backoffBaseMs * 2 ** n)
  return Math.min(REALTIME.backoffMaxMs, Math.round(base * (0.8 + 0.4 * clamp01(random))))
}

/** Who receives an event, before the hub looks anyone up. */
export type Audience =
  | { kind: 'members'; conversationId: ID; except?: ID }
  | { kind: 'user'; userId: ID }
  | { kind: 'presence'; userId: ID }
  | { kind: 'everyone'; except?: ID }

/**
 * The fields of a server event that routing reads. Structural, so the `serverEventSchema` union
 * (`shared/realtime/events.ts`) and `interface`-declared payloads like `MessageWire` are assignable to it (it has no
 * index signature). Fields the router does not read are not named; object literals must be built as `const` values
 * or with `satisfies` so extra fields do not trip the excess-property check.
 */
export type RoutedEvent =
  | { t: 'message.new' | 'message.edited'; message: { conversationId: ID } }
  | { t: 'message.deleted'; conversationId: ID }
  | { t: 'conversation.changed'; conversationId: ID }
  | { t: 'read'; conversationId: ID }
  | { t: 'typing'; conversationId: ID; userId: ID }
  | { t: 'presence'; userId: ID }
  | { t: 'alert.changed' }
  | { t: 'feed.posted'; authorId: ID }
  | { t: 'post.counts' }
  | { t: 'comment.changed' }
  | { t: 'listing.changed' }
  | { t: 'pong' }

/**
 * The audience of a server event, or null when it is not broadcast (`pong` is answered on the one socket).
 * `alert.changed` has no person in its payload (`{ unread }`), so the publisher passes the recipient as
 * `recipientId`; without one the event has no audience. Message events include the author (their other tabs
 * dedupe by `clientId`/`id`); `post.counts` and `comment.changed` go to everyone and the client ignores its own
 * `actorId`.
 */
export function audienceFor(e: RoutedEvent, recipientId?: ID): Audience | null {
  // A writer that knows exactly who must hear (RC.7): the friends of a person who just hid their online status, a person who was
  // just removed from a conversation. The usual audience would resolve against the state AFTER the change and reach nobody.
  if (recipientId !== undefined && (e.t === 'presence' || e.t === 'conversation.changed')) return { kind: 'user', userId: recipientId }
  switch (e.t) {
    case 'message.new':
    case 'message.edited':
      return { kind: 'members', conversationId: e.message.conversationId }
    case 'message.deleted':
    case 'conversation.changed':
    case 'read':
      return { kind: 'members', conversationId: e.conversationId }
    case 'typing':
      return {
        kind: 'members',
        conversationId: e.conversationId,
        except: e.userId,
      }
    case 'presence':
      return { kind: 'presence', userId: e.userId }
    case 'alert.changed':
      return recipientId ? { kind: 'user', userId: recipientId } : null
    case 'feed.posted':
      return { kind: 'everyone', except: e.authorId }
    case 'post.counts':
    case 'comment.changed':
      return { kind: 'everyone' }
    case 'listing.changed':
      // The event names no person (privacy): the writer passes the actor as `recipientId` and that person is skipped.
      return recipientId ? { kind: 'everyone', except: recipientId } : { kind: 'everyone' }
    default:
      return null
  }
}

/** The lookups the hub gives `resolveAudience`. All are in-memory reads; none may touch the database. */
export interface AudienceContext {
  /** The ACTIVE members of a conversation (not former members). */
  members(conversationId: ID): Iterable<ID>
  /** The friends of a person, whether or not they have presence on. */
  friends(userId: ID): Iterable<ID>
  /** Whether a person has "Show when I'm online" on. */
  showsOnline(userId: ID): boolean
  /** Everyone with an open socket. */
  connected(): Iterable<ID>
  /** Whether a person is blocked (admin block); a blocked person receives nothing. */
  blocked(userId: ID): boolean
}

/**
 * The people who receive an event with this audience: each once, in lookup order, never a blocked person.
 * Presence goes only to friends with presence on, and to nobody when the person it is about has it off
 * (both people must have it on).
 */
export function resolveAudience(a: Audience, ctx: AudienceContext): ID[] {
  let candidates: Iterable<ID>
  switch (a.kind) {
    case 'members':
      candidates = ctx.members(a.conversationId)
      break
    case 'user':
      candidates = [a.userId]
      break
    case 'presence':
      candidates = ctx.showsOnline(a.userId) ? ctx.friends(a.userId) : []
      break
    case 'everyone':
      candidates = ctx.connected()
      break
  }
  const except = a.kind === 'members' || a.kind === 'everyone' ? a.except : undefined
  const seen = new Set<ID>()
  const out: ID[] = []
  for (const id of candidates) {
    if (id === except || seen.has(id) || ctx.blocked(id)) continue
    if (a.kind === 'presence' && !ctx.showsOnline(id)) continue
    seen.add(id)
    out.push(id)
  }
  return out
}
