import { DATA_ROUTES } from '@shared/data-api.ts'
import type { FriendsRepo } from '../repos'
import type { HttpContext } from './context'
import { keys } from './keys'
import * as wire from './wire'

export function createFriends(ctx: HttpContext): FriendsRepo {
  /** Every change refreshes the same set; alerts too, since they show the request's status. */
  async function change<T>(actorId: string, run: () => Promise<T>): Promise<T> {
    await ctx.me(actorId)
    const result = await run()
    ctx.invalidate(
      keys.friendStates,
      keys.friendsAll,
      keys.incoming,
      keys.suggestionsAll,
      ['feed', 'friends'],
      keys.notifications,
    )
    return result
  }

  return {
    async state(viewerId, otherId) {
      await ctx.me(viewerId)
      return ctx.call('GET', DATA_ROUTES.friendState(otherId), wire.friendState)
    },
    send: (fromId, toId) =>
      change(fromId, () => ctx.call('POST', DATA_ROUTES.friendRequests(), wire.friendRequest, { toId })),
    cancel: (fromId, toId) => change(fromId, () => ctx.call('DELETE', DATA_ROUTES.friendRequestTo(toId), wire.nothing)),
    accept: (viewerId, requestId) =>
      change(viewerId, () => ctx.call('POST', DATA_ROUTES.friendRequestAccept(requestId), wire.nothing)),
    decline: (viewerId, requestId) =>
      change(viewerId, () => ctx.call('POST', DATA_ROUTES.friendRequestDecline(requestId), wire.nothing)),
    unfriend: (viewerId, otherId) => change(viewerId, () => ctx.call('DELETE', DATA_ROUTES.friend(otherId), wire.nothing)),
    friendsOf: (userId) => ctx.call('GET', DATA_ROUTES.userFriends(userId), wire.users),
    friendIds: (userId) => ctx.call('GET', DATA_ROUTES.userFriendIds(userId), wire.strings),
    async incoming(userId) {
      await ctx.me(userId)
      return ctx.call('GET', DATA_ROUTES.incomingRequests(), wire.incoming)
    },
    async suggestions(userId, limit) {
      await ctx.me(userId)
      return ctx.call('GET', DATA_ROUTES.friendSuggestions(limit), wire.users)
    },
  }
}
