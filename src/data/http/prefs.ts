import { DATA_ROUTES } from '@shared/data-api.ts'
import type { PrefsRepo } from '../repos'
import { readUiPrefs, writeUiPrefs } from '../ui-prefs'
import type { HttpContext } from './context'
import { keys } from './keys'
import * as wire from './wire'

export function createPrefs(ctx: HttpContext): PrefsRepo {
  return {
    getUi: readUiPrefs,
    setUi: writeUiPrefs,
    async getAlerts(userId) {
      await ctx.me(userId)
      return ctx.call('GET', DATA_ROUTES.alertPrefs(), wire.alertPrefs)
    },
    async setAlerts(userId, patch) {
      await ctx.me(userId)
      const epoch = ctx.session.epoch()
      const prefs = await ctx.call('PATCH', DATA_ROUTES.alertPrefs(), wire.alertPrefs, patch)
      if (epoch === ctx.session.epoch()) ctx.queryClient.setQueryData(keys.alertPrefs, prefs)
      return prefs
    },
  }
}
