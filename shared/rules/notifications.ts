// Notification grouping (SPEC §6.10). Pure: the server applies these inside transactions.
import type { ID, Notification, NotificationType } from '../domain/types.ts'

/** The merge key of unread like, comment and listing-save notifications for one post (a listing is its post); other types never merge. */
export function groupKeyFor(type: NotificationType, postId?: string): string | undefined {
  if ((type === 'like' || type === 'comment' || type === 'listing_saved') && postId) return `${type}:${postId}`
  return undefined
}

/** Adds `actorId` at the front (newest first), without duplicates, and moves the group up (`updatedAt = now`). */
export function addActor(n: Notification, actorId: ID, now: string): Notification {
  return { ...n, actorIds: [actorId, ...n.actorIds.filter((id) => id !== actorId)], updatedAt: now }
}

/** Removes `actorId` (an unlike). `null` when no actors remain: the caller deletes the notification. */
export function removeActor(n: Notification, actorId: ID): Notification | null {
  const actorIds = n.actorIds.filter((id) => id !== actorId)
  if (actorIds.length === 0) return null
  return actorIds.length === n.actorIds.length ? n : { ...n, actorIds }
}
