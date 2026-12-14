// Who is online, and the "Show when I'm online" setting (RC-spec §4 Presence, PLAN RC.12).
import { CHAT_ROUTES, type PrivacyPrefs } from '@shared/chat-api.ts'
import type { PresenceRepo } from '../repos'
import type { HttpContext } from './context'
import { keys } from './keys'
import * as wire from './chat-wire'

export function createPresence(ctx: HttpContext): PresenceRepo {
  /** Counts the changes: only the newest one's answer, or failure, touches the cache. */
  let latest = 0
  /** The changes with a request out, and whether the newest one failed on top of an unanswered guess (read it again once all are answered). */
  let inFlight = 0
  let stale = false
  return {
    async online() {
      return (await ctx.call('GET', CHAT_ROUTES.presence(), wire.presence)).online
    },
    getPrivacy: () => ctx.call('GET', CHAT_ROUTES.privacyPrefs(), wire.privacy),
    /**
     * The switch shows the change at once; a failure puts the old value back. A read that is out cannot overwrite it.
     * When an earlier change was still out at the start, the old value is that change's guess, so a failure reads the
     * server's value again (once every change is answered) instead of restoring it.
     */
    async setPrivacy(showOnline) {
      const epoch = ctx.session.epoch()
      const mine = ++latest
      const chained = inFlight > 0
      inFlight++
      await ctx.queryClient.cancelQueries({ queryKey: keys.privacy })
      const before = ctx.queryClient.getQueryData<PrivacyPrefs>(keys.privacy)
      ctx.queryClient.setQueryData<PrivacyPrefs>(keys.privacy, { showOnline })
      try {
        const prefs = await ctx.call('PUT', CHAT_ROUTES.privacyPrefs(), wire.privacy, { showOnline })
        if (epoch === ctx.session.epoch() && mine === latest) {
          ctx.queryClient.setQueryData(keys.privacy, prefs)
          // The dot in the list and the online list change with it.
          ctx.invalidate(keys.presence, keys.conversations)
        }
        return prefs
      } catch (error) {
        if (epoch === ctx.session.epoch() && mine === latest) {
          if (before && !chained) ctx.queryClient.setQueryData(keys.privacy, before)
          else stale = true
        }
        throw error
      } finally {
        inFlight--
        if (inFlight === 0 && stale) {
          stale = false
          // The server's value, and what hangs on it: the online list and the dots in the conversation list.
          if (epoch === ctx.session.epoch()) ctx.invalidate(keys.privacy, keys.presence, keys.conversations)
        }
      }
    },
  }
}
