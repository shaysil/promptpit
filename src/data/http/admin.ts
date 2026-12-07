import { DATA_ROUTES } from '@shared/data-api.ts'
import type { AdminRepo } from '../repos'
import type { HttpContext } from './context'
import * as wire from './wire'

export function createAdmin(ctx: HttpContext): AdminRepo {
  return {
    accounts: () => ctx.call('GET', DATA_ROUTES.adminAccounts(), wire.accounts),
    setPassword: (userId, newPassword) =>
      ctx.call('POST', DATA_ROUTES.adminPassword(userId), wire.nothing, { newPassword }),
  }
}
