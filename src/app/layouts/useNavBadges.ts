import { useChatUnread } from '@/data'
import type { NavId } from './nav-config'
import { useUnreadAlerts } from './useUnreadAlerts'

/**
 * The badge number of each nav item: unread alerts on Alerts, unread (unmuted) conversations on Messages, none on the
 * others. 0 hides the badge. Both bars call it once and look the item up.
 */
export function useNavBadges(): Partial<Record<NavId, number>> {
  return { alerts: useUnreadAlerts(), messages: useChatUnread() }
}
