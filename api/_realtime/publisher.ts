// How the repositories reach the live hub (RC-spec "Hub", PLAN RC.4). A repository never touches a socket: it collects what
// happened in an `Outbox` while its transaction runs, and calls `flush` AFTER the commit, so a rollback publishes nothing.
// `Publisher` is the whole surface the hub offers to `api/`; `RouteDeps.hub` supplies it, and a missing hub is a no-op.
import type { ID } from '../../shared/domain/types.ts'
import { audienceFor } from '../../shared/rules/realtime.ts'
import type { ServerEvent } from '../../shared/realtime/events.ts'

export interface Publisher {
  /**
   * Sends an event to its audience (`audienceFor`). `recipientId` is the person an `alert.changed` is for: that event
   * names nobody, so without it nobody gets it.
   */
  publish(e: ServerEvent, recipientId?: ID): void
  /** Forgets the cached member list of a conversation. Call it before `publish` when membership changed. */
  invalidateConversation(conversationId: ID): void
  /** Forgets what the hub cached about a person (friends, "Show when I'm online"). */
  invalidateUser(userId: ID): void
  /** Closes every connection of a person with this close code (`WS_CLOSE` in the hub). */
  closeUser(userId: ID, code: number): void
  /** Closes the connections of one session (sign-out). */
  closeSession(sessionId: string): void
}

/** The publisher when no hub runs (tests of other routes, the dev bridge before the hub exists). */
export const noopPublisher: Publisher = {
  publish() {},
  invalidateConversation() {},
  invalidateUser() {},
  closeUser() {},
  closeSession() {},
}

/** The hub of `deps`, or the no-op when there is none. */
export function publisherOf(deps: { hub?: () => Publisher }): Publisher {
  return deps.hub?.() ?? noopPublisher
}

/** One call a `recordingPublisher` saw. */
export type PublisherCall =
  | { op: 'publish'; event: ServerEvent; recipientId?: ID }
  | { op: 'invalidateConversation'; conversationId: ID }
  | { op: 'invalidateUser'; userId: ID }
  | { op: 'closeUser'; userId: ID; code: number }
  | { op: 'closeSession'; sessionId: string }

/** A publisher for tests: it writes each call to `calls` in order, and the published events to `events`. */
export function recordingPublisher(): Publisher & { calls: PublisherCall[]; events: ServerEvent[] } {
  const calls: PublisherCall[] = []
  const events: ServerEvent[] = []
  return {
    calls,
    events,
    publish(event, recipientId) {
      calls.push(recipientId === undefined ? { op: 'publish', event } : { op: 'publish', event, recipientId })
      events.push(event)
    },
    invalidateConversation(conversationId) {
      calls.push({ op: 'invalidateConversation', conversationId })
    },
    invalidateUser(userId) {
      calls.push({ op: 'invalidateUser', userId })
    },
    closeUser(userId, code) {
      calls.push({ op: 'closeUser', userId, code })
    },
    closeSession(sessionId) {
      calls.push({ op: 'closeSession', sessionId })
    },
  }
}

// The error name only: a driver error can hold SQL or row values (the same rule as `logFailure` in server/adapter.ts, which
// api/ does not import).
function logFailure(what: string, error: unknown): void {
  console.error(`[realtime] ${what} failed (${error instanceof Error ? error.name : typeof error})`)
}

/**
 * What a write wants to tell the hub, collected while its transaction runs and sent by `flush` after the commit. Order in
 * `flush`: every conversation and person invalidation first (so a person just removed no longer receives the event, and a
 * person just added does; a changed friend list or "Show when I'm online" counts at once), then the added events in the order given, then the events for one named person (`addTo`), then one `alert.changed` per person. `flush` never throws: a
 * failing step is logged by name and the others still run, except that a conversation (or a person, for `presence`) whose
 * invalidation failed gets no events: the cache may be stale, and publishing could reach a former member.
 */
export class Outbox {
  private events: ServerEvent[] = []
  private conversations = new Set<ID>()
  private users = new Set<ID>()
  private alerts = new Set<ID>()
  private named: { recipientId: ID; event: Extract<ServerEvent, { t: 'presence' | 'conversation.changed' | 'listing.changed' }> }[] = []

  /** `alert.changed` is not added here (`alertChanged` carries the recipient), `listing.changed` goes through `addExcept`, and `pong` is never queued. */
  add(e: Exclude<ServerEvent, { t: 'alert.changed' | 'pong' | 'listing.changed' }>): void {
    this.events.push(e)
  }

  /**
   * An event for ONE named person, sent after the invalidations and the added events: a `presence` that hides someone from a friend
   * (after "Show when I'm online" went off, or an unfriend, the audience rule would reach nobody) or a `conversation.changed`
   * for a person who is no longer a member (their other tabs refresh). Only these two events take a recipient (`audienceFor`).
   */
  addTo(recipientId: ID, event: Extract<ServerEvent, { t: 'presence' | 'conversation.changed' }>): void {
    this.named.push({ recipientId, event })
  }

  /**
   * `listing.changed` carries no person: `exceptId` (the actor) is passed to `publish` as its second argument, and `audienceFor`
   * sends the event to everyone but that person. Sent in the same step as `addTo` events.
   */
  addExcept(exceptId: ID, event: Extract<ServerEvent, { t: 'listing.changed' }>): void {
    this.named.push({ recipientId: exceptId, event })
  }

  invalidate(conversationId: ID): void {
    this.conversations.add(conversationId)
  }

  /** What the hub cached about `userId` (friends, "Show when I'm online") changed: `flush` invalidates it before any event. */
  invalidateUser(userId: ID): void {
    this.users.add(userId)
  }

  /** `userId` has a new unread alert count: `flush` reads it with `unreadOf` (one call for all) and sends `alert.changed` to them. */
  alertChanged(userId: ID): void {
    this.alerts.add(userId)
  }

  async flush(p: Publisher, unreadOf: (userIds: readonly ID[]) => Promise<ReadonlyMap<ID, number>>): Promise<void> {
    const { events, conversations, users, alerts, named } = this
    this.events = []
    this.named = []
    this.conversations = new Set()
    this.users = new Set()
    this.alerts = new Set()

    const stale = new Set<ID>()
    const staleUsers = new Set<ID>()
    for (const id of conversations) {
      try {
        p.invalidateConversation(id)
      } catch (error) {
        stale.add(id)
        logFailure('invalidate conversation', error)
      }
    }
    for (const id of users) {
      try {
        p.invalidateUser(id)
      } catch (error) {
        staleUsers.add(id)
        logFailure('invalidate user', error)
      }
    }
    for (const e of events) {
      const audience = audienceFor(e)
      if (audience?.kind === 'members' && stale.has(audience.conversationId)) continue
      if (audience?.kind === 'presence' && staleUsers.has(audience.userId)) continue
      try {
        p.publish(e)
      } catch (error) {
        logFailure('publish', error)
      }
    }
    for (const { recipientId, event } of named) {
      try {
        p.publish(event, recipientId)
      } catch (error) {
        logFailure('publish', error)
      }
    }
    // With no hub nobody can hear: no query. Otherwise one read for all recipients; when it fails, no alert goes (logged by name).
    if (alerts.size === 0 || p === noopPublisher) return
    let counts: ReadonlyMap<ID, number>
    try {
      counts = await unreadOf([...alerts])
    } catch (error) {
      logFailure('alert', error)
      return
    }
    for (const userId of alerts) {
      try {
        p.publish({ t: 'alert.changed', unread: counts.get(userId) ?? 0 }, userId)
      } catch (error) {
        logFailure('alert', error)
      }
    }
  }
}
