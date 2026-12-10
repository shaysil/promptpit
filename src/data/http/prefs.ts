import { DATA_ROUTES } from '@shared/data-api.ts'
import type { PrefsRepo } from '../repos'
import type { AlertPrefs } from '../types'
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
    /** The cache shows the change at once; a failure puts back the keys this call changed, and only those. */
    async setAlerts(userId, patch) {
      await ctx.me(userId)
      const epoch = ctx.session.epoch()
      const before = ctx.queryClient.getQueryData<AlertPrefs>(keys.alertPrefs)
      if (before) ctx.queryClient.setQueryData(keys.alertPrefs, { ...before, ...patch })
      try {
        const prefs = await ctx.call('PATCH', DATA_ROUTES.alertPrefs(), wire.alertPrefs, patch)
        if (epoch === ctx.session.epoch()) ctx.queryClient.setQueryData(keys.alertPrefs, prefs)
        return prefs
      } catch (error) {
        if (before && epoch === ctx.session.epoch()) {
          const back = Object.fromEntries(Object.keys(patch).map((key) => [key, before[key as keyof AlertPrefs]]))
          ctx.queryClient.setQueryData<AlertPrefs>(keys.alertPrefs, (now) => now && { ...now, ...back })
        }
        throw error
      }
    },
  }
}
