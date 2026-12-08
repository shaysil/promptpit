import { useUnreadCount } from '@/data'

/** The badge's number: unread alerts, polled by the data layer. 0 hides the badge. */
export function useUnreadAlerts(): number {
  return useUnreadCount()
}
