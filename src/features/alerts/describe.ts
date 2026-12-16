import { REACTION_GLYPH, type Reaction } from '@shared/rules/reactions.ts'
import type { FriendRequest, Notification, User } from '@/data/types'
import { isolate } from '@/lib/bidi'

const OTHERS = {
  friend_request: 'alerts.friendRequest',
  friend_accept: 'alerts.friendAccept',
  friend_post: 'alerts.friendPost',
  listing_reviewed: 'alerts.listingReviewed',
} as const

/**
 * Where a mention happened, as the key of its sentence. A mention is never grouped: one person. A mention in a chat message
 * (`n.conversationId`, RC-spec §6) names the group (`conversationName`) or, in a direct conversation, has no name to give.
 */
function mentionKey(n: Notification, conversationName: string | undefined): string {
  if (n.conversationId) return conversationName ? 'alerts.mention.group' : 'alerts.mention.direct'
  return n.commentId ? 'alerts.mention.comment' : 'alerts.mention.post'
}

/**
 * The sentence of one alert (SPEC §6.10), as an i18n key and its values. `actors` are the people of
 * `n.actorIds`, newest first; the number of others comes from the alert itself.
 */
export function describeNotification(
  n: Notification & { reaction?: Reaction | 'mixed' },
  actors: Pick<User, 'displayName'>[],
  ctx: { requestStatus?: FriendRequest['status']; conversationName?: string },
): { key: string; values: Record<string, string | number>; reaction?: Exclude<Reaction, 'like'> } {
  const [a = '', b = ''] = actors.map((actor) => isolate(actor.displayName))
  if (n.type === 'mention') {
    const key = mentionKey(n, ctx.conversationName)
    // A group's name is anyone's text: isolated, so a Hebrew name inside English (or the reverse) keeps its own direction.
    return { key, values: key === 'alerts.mention.group' ? { a, name: isolate(ctx.conversationName!) } : { a } }
  }
  if (n.type === 'like' || n.type === 'comment' || n.type === 'listing_saved') {
    // A save of a listing is grouped like a like (MK-spec §4).
    const base = n.type === 'listing_saved' ? 'alerts.listingSaved' : `alerts.${n.type}`
    // A like alert whose people did not all just like says what they did (UX-spec §8.7); the glyph is isolated, so it stays
    // in place in Hebrew.
    if (n.type === 'like' && n.reaction && n.reaction !== 'like') {
      const reactionBase = n.reaction === 'mixed' ? 'alerts.reactionMixed' : 'alerts.reaction'
      const glyph: Record<string, string> = n.reaction === 'mixed' ? {} : { glyph: isolate(REACTION_GLYPH[n.reaction]) }
      // `reaction` is the one all the people used: the caller names it for screen readers (an emoji has no good spoken name).
      const reaction = n.reaction === 'mixed' ? {} : { reaction: n.reaction }
      if (n.actorIds.length > 2) return { key: `${reactionBase}.many`, values: { a, count: n.actorIds.length - 1, ...glyph }, ...reaction }
      if (n.actorIds.length === 2) return { key: `${reactionBase}.pair`, values: { a, b, ...glyph }, ...reaction }
      return { key: `${reactionBase}.single`, values: { a, ...glyph }, ...reaction }
    }
    if (n.actorIds.length > 2) return { key: `${base}.many`, values: { a, count: n.actorIds.length - 1 } }
    if (n.actorIds.length === 2) return { key: `${base}.pair`, values: { a, b } }
    return { key: `${base}.single`, values: { a } }
  }
  const friends = n.type === 'friend_request' && ctx.requestStatus === 'accepted'
  return { key: friends ? 'alerts.nowFriends' : OTHERS[n.type], values: { a } }
}
