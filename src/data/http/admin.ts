import { DATA_ROUTES, type AccountSummary } from '@shared/data-api.ts'
import type { AdminRepo } from '../repos'
import type { HttpContext } from './context'
import { keys } from './keys'
import * as wire from './wire'

export function createAdmin(ctx: HttpContext): AdminRepo {
  // Read the list again whatever the answer: a reset is several steps on the server, and a 404 means a row is gone.
  const change = (path: string, body?: unknown, applied?: () => void) =>
    ctx
      .call('POST', path, wire.nothing, body)
      .then(applied)
      .finally(() => ctx.invalidate(keys.accounts))

  return {
    accounts: () => ctx.call('GET', DATA_ROUTES.adminAccounts(), wire.accounts),
    setPassword: (userId, newPassword) => change(DATA_ROUTES.adminPassword(userId), { newPassword }),
    setBlocked: (userId, blocked) =>
      change((blocked ? DATA_ROUTES.adminBlock : DATA_ROUTES.adminUnblock)(userId), undefined, () => {
        // The row says so at once, not one read later, so its button cannot send the same change again.
        ctx.queryClient.setQueryData<AccountSummary[]>(keys.accounts, (rows) =>
          rows?.map((row) => (row.userId === userId ? { ...row, blocked } : row)),
        )
      }),
  }
}
