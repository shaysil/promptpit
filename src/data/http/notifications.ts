import { DATA_ROUTES } from '@shared/data-api.ts'
import type { NotificationsRepo } from '../repos'
import type { HttpContext } from './context'
import { keys } from './keys'
import * as wire from './wire'

export function createNotifications(ctx: HttpContext): NotificationsRepo {
  async function change(recipientId: string, path: string) {
    await ctx.me(recipientId)
    await ctx.call('POST', path, wire.nothing)
    ctx.invalidate(keys.notifications)
  }

  return {
    async list(recipientId, limit) {
      await ctx.me(recipientId)
      return ctx.call('GET', DATA_ROUTES.notifications(limit), wire.notifications)
    },
    async unreadCount(recipientId) {
      await ctx.me(recipientId)
      return (await ctx.call('GET', DATA_ROUTES.unreadCount(), wire.unreadCount)).count
    },
    markRead: (recipientId, id) => change(recipientId, DATA_ROUTES.notificationRead(id)),
    markAllRead: (recipientId) => change(recipientId, DATA_ROUTES.notificationsReadAll()),
  }
}
