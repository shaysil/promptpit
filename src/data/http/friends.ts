import { DATA_ROUTES } from '@shared/data-api.ts'
import { DataError } from '@shared/domain/errors.ts'
import type { FriendsRepo } from '../repos'
import type { HttpContext } from './context'
import { keys } from './keys'
import * as wire from './wire'

export function createFriends(ctx: HttpContext): FriendsRepo {
  /**
   * Every change refreshes the same set; alerts too, since they show the request's status. It resolves (or rejects)
   * only once the friend states on screen were read again, so a button never shows the old one after its action. A
   * refusal means this copy was out of date, so it refreshes as well.
   */
  async function change<T>(actorId: string, run: () => Promise<T>): Promise<T> {
    await ctx.me(actorId)
    const refresh = async () => {
      ctx.invalidate(keys.friendsAll, keys.incoming, keys.suggestionsAll, ['feed', 'friends'], keys.notifications)
      await ctx.queryClient.invalidateQueries({ queryKey: keys.friendStates })
    }
    let result: T
    try {
      result = await run()
    } catch (error) {
      if (error instanceof DataError && ['not_found', 'conflict', 'forbidden'].includes(error.code)) await refresh()
      // An admin-blocked account (SPEC §6.12) was still offered here: read the people again, so it is marked blocked and leaves the lists.
      if (error instanceof DataError && error.code === 'forbidden' && error.reason === 'blocked') {
        ctx.invalidate(keys.users, keys.userAll, ['likers'])
      }
      throw error
    }
    await refresh()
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
