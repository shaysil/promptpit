// The friend-request state machine's read side (SPEC §6.8). Pure: the server applies the writes.
import type { FriendRequest, FriendState, Friendship, ID } from '../domain/types.ts'

/** The canonical (sorted) key of a friendship, so `userA < userB` always holds. */
export function pairOf(a: ID, b: ID): { userA: ID; userB: ID } {
  return a < b ? { userA: a, userB: b } : { userA: b, userB: a }
}

/**
 * What the viewer sees for another person. `ctx` holds what the caller loaded for this pair; anything
 * about a different pair is ignored. Only pending requests count, so declined, cancelled and accepted
 * ones read as 'none' (an accepted request is represented by the friendship). If requests are pending
 * in both directions (a race), the viewer sees 'incoming' so they can accept.
 */
export function deriveFriendState(
  viewerId: ID,
  otherId: ID,
  ctx: { friendship?: Friendship; requests: FriendRequest[] },
): FriendState {
  if (viewerId === otherId) return { state: 'self' }

  const pair = pairOf(viewerId, otherId)
  if (ctx.friendship && ctx.friendship.userA === pair.userA && ctx.friendship.userB === pair.userB) {
    return { state: 'friends' }
  }

  const pending = ctx.requests.filter((r) => r.status === 'pending')
  const incoming = pending.find((r) => r.fromId === otherId && r.toId === viewerId)
  if (incoming) return { state: 'incoming', requestId: incoming.id }
  if (pending.some((r) => r.fromId === viewerId && r.toId === otherId)) return { state: 'outgoing' }
  return { state: 'none' }
}
