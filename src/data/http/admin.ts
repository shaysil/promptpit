import { DATA_ROUTES } from '@shared/data-api.ts'
import type { AdminRepo } from '../repos'
import type { HttpContext } from './context'
import { keys } from './keys'
import * as wire from './wire'

export function createAdmin(ctx: HttpContext): AdminRepo {
  // Read the list again whatever the answer: a reset is several steps on the server, and a 404 means a row is gone.
  const change = (path: string, body?: unknown) =>
    ctx.call('POST', path, wire.nothing, body).finally(() => ctx.invalidate(keys.accounts))

  return {
    accounts: () => ctx.call('GET', DATA_ROUTES.adminAccounts(), wire.accounts),
    setPassword: (userId, newPassword) => change(DATA_ROUTES.adminPassword(userId), { newPassword }),
    setBlocked: (userId, blocked) => change((blocked ? DATA_ROUTES.adminBlock : DATA_ROUTES.adminUnblock)(userId)),
  }
}
