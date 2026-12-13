// Who is online, and the "Show when I'm online" setting (RC-spec §4 Presence, PLAN RC.12).
import { CHAT_ROUTES, type PrivacyPrefs } from '@shared/chat-api.ts'
import type { PresenceRepo } from '../repos'
import type { HttpContext } from './context'
import { keys } from './keys'
import * as wire from './chat-wire'

export function createPresence(ctx: HttpContext): PresenceRepo {
  return {
    async online() {
      return (await ctx.call('GET', CHAT_ROUTES.presence(), wire.presence)).online
    },
    getPrivacy: () => ctx.call('GET', CHAT_ROUTES.privacyPrefs(), wire.privacy),
    /** The switch shows the change at once; a failure puts the old value back. */
    async setPrivacy(showOnline) {
      const epoch = ctx.session.epoch()
      const before = ctx.queryClient.getQueryData<PrivacyPrefs>(keys.privacy)
      ctx.queryClient.setQueryData<PrivacyPrefs>(keys.privacy, { showOnline })
      try {
        const prefs = await ctx.call('PUT', CHAT_ROUTES.privacyPrefs(), wire.privacy, { showOnline })
        if (epoch === ctx.session.epoch()) {
          ctx.queryClient.setQueryData(keys.privacy, prefs)
          // The dot in the list and the online list change with it.
          ctx.invalidate(keys.presence, keys.conversations)
        }
        return prefs
      } catch (error) {
        if (epoch === ctx.session.epoch()) {
          if (before) ctx.queryClient.setQueryData(keys.privacy, before)
          else ctx.invalidate(keys.privacy)
        }
        throw error
      }
    },
  }
}
