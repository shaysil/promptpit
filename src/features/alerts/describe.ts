import type { FriendRequest, Notification, User } from '@/data/types'
import { isolate } from '@/lib/bidi'

const OTHERS = {
  friend_request: 'alerts.friendRequest',
  friend_accept: 'alerts.friendAccept',
  friend_post: 'alerts.friendPost',
} as const

/**
 * The sentence of one alert (SPEC §6.10), as an i18n key and its values. `actors` are the people of
 * `n.actorIds`, newest first; the number of others comes from the alert itself.
 */
export function describeNotification(
  n: Notification,
  actors: Pick<User, 'displayName'>[],
  ctx: { requestStatus?: FriendRequest['status'] },
): { key: string; values: Record<string, string | number> } {
  const [a = '', b = ''] = actors.map((actor) => isolate(actor.displayName))
  // Neutral wording for one or many people; the real mention copy (post or comment, IM.20) replaces this key.
  if (n.type === 'mention') return { key: 'alerts.mentionFallback', values: { a } }
  if (n.type === 'like' || n.type === 'comment') {
    if (n.actorIds.length > 2) return { key: `alerts.${n.type}.many`, values: { a, count: n.actorIds.length - 1 } }
    if (n.actorIds.length === 2) return { key: `alerts.${n.type}.pair`, values: { a, b } }
    return { key: `alerts.${n.type}.single`, values: { a } }
  }
  const friends = n.type === 'friend_request' && ctx.requestStatus === 'accepted'
  return { key: friends ? 'alerts.nowFriends' : OTHERS[n.type], values: { a } }
}
