import { DATA_ROUTES } from '@shared/data-api.ts'
import type { UsersRepo } from '../repos'
import { orUndefined, type HttpContext } from './context'
import { keys } from './keys'
import * as wire from './wire'

export function createUsers(ctx: HttpContext): UsersRepo {
  return {
    get: (id) => orUndefined(ctx.call('GET', DATA_ROUTES.user(id), wire.user)),
    getByHandle: (handle) => orUndefined(ctx.call('GET', DATA_ROUTES.userByHandle(handle), wire.user)),
    list: () => ctx.call('GET', DATA_ROUTES.users(), wire.users),
    async update(id, patch) {
      await ctx.me(id)
      const user = await ctx.call('PATCH', DATA_ROUTES.user(id), wire.user, patch)
      ctx.touch(`user:${id}`)
      ctx.session.replaceUser(user)
      ctx.invalidate(keys.users, keys.userAll)
      // A replaced or removed photo frees its bytes (the old row goes in the same request).
      if (patch.avatarMediaId !== undefined) ctx.invalidate(keys.mediaUsage, keys.mediaCohort)
      return user
    },
  }
}
