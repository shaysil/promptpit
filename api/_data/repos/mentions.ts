// @mentions on the server (IM-spec §4, §5; chat messages, RC-spec §6). A caption, comment or message holds `<@USER_ID>` tokens. Before it is saved the
// server keeps the first 10 tokens of people who exist and turns every other token into plain `@handle` / `@unknown`
// text (`capMentions`), so a dropped token can never alert anyone later. The `mentions` table holds who each post or
// comment mentions: an edit is diffed against it, so only people ADDED by the edit get an alert, and a person REMOVED by
// it loses the alert they have not read. A message passes `allowed` (its conversation's active members who are not blocked):
// a token of anyone else is plain text, like an unknown person. Every function takes the caller's transaction. Server-only.
import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm'
import { DataError } from '../../../shared/domain/errors.ts'
import { LIMITS } from '../../../shared/domain/limits.ts'
import { CHAT_LIMITS } from '../../../shared/rules/chat.ts'
import { capMentions, displayLength, mentionIds } from '../../../shared/rules/mentions.ts'
import type { Tx } from '../../_db/client.ts'
import { comments, conversationMembers, mentions, messages, notifications, posts, profiles, user } from '../../_db/schema.ts'
import type { Outbox } from '../../_realtime/publisher.ts'
import { notify } from './events.ts'

/** What holds the mentions: a post (its caption), a comment, or a chat message (its text). */
export type MentionSource =
  | { type: 'post' | 'comment'; id: string; postId: string; authorId: string }
  | { type: 'message'; id: string; conversationId: string; authorId: string }

/** The text a source holds: a post's caption, a comment or a message's text. Its limit counts each mention as `@handle`. */
const LIMIT = { post: LIMITS.caption, comment: LIMITS.comment, message: CHAT_LIMITS.bodyMax } as const

/**
 * Who a message may mention: the active members of its conversation whose account is not blocked (RC-spec §5: a blocked member
 * "can't be mentioned") and who can SEE the message, that is, one of their membership periods covers `at` (the message's
 * `createdAt`; `visibleIn`). Someone added or rejoined after the message was sent cannot see it, so an edit inside the 15-minute
 * window may not alert them. Pass it as `allowed`. Read it inside the transaction, with the conversation locked.
 */
export async function mentionableIn(tx: Tx, conversationId: string, at: Date): Promise<Set<string>> {
  const rows = await tx
    .select({ id: conversationMembers.userId })
    .from(conversationMembers)
    .innerJoin(user, eq(user.id, conversationMembers.userId))
    .where(
      and(
        eq(conversationMembers.conversationId, conversationId),
        isNull(conversationMembers.leftAt),
        sql`${user.banned} is not true`,
        sql`exists (
          select 1 from ${conversationMembers} as seen
          where seen.conversation_id = ${conversationMembers.conversationId} and seen.user_id = ${conversationMembers.userId}
            and ${at} >= seen.joined_at and (seen.left_at is null or ${at} < seen.left_at)
        )`,
      ),
    )
  return new Set(rows.map((r) => r.id))
}

/**
 * The text to store and the people it mentions (each once, in order). Invalid tokens (an id that is nobody's, or past
 * the 10th) are already plain text in `text`. A text longer than the limit once mentions show as `@handle` is `invalid`
 * (`too_big`), the exact check behind the schema's `floorLength`. With `allowed`, a token of anyone outside it is plain text too.
 * Reads only; call it before the insert or update.
 */
export async function resolveMentions(
  tx: Tx,
  type: MentionSource['type'],
  stored: string,
  allowed?: ReadonlySet<string>,
): Promise<{ text: string; ids: string[] }> {
  const wanted = [...new Set(mentionIds(stored))]
  const handles = new Map<string, string>()
  if (wanted.length > 0) {
    const rows = await tx.select({ id: profiles.userId, handle: profiles.handle }).from(profiles).where(inArray(profiles.userId, wanted))
    for (const row of rows) handles.set(row.id, row.handle)
  }
  const handleOf = (id: string) => handles.get(id)
  const text = capMentions(stored, (id) => handles.has(id) && (allowed === undefined || allowed.has(id)), handleOf)
  if (displayLength(text, handleOf) > LIMIT[type]) throw new DataError('invalid', 'too_big')
  return { text, ids: [...new Set(mentionIds(text))] }
}

/**
 * Writes the source's mentions after the post or comment row exists: the added people get a `mention` alert (never
 * grouped; none for the author themselves or someone with mentions off), the removed people lose the alert they have
 * not read (a read one stays). Returns the people who now have an alert from this call. With an `outbox`, each person whose
 * alerts changed gets `alert.changed` after the commit (RC.10). A message mention alert carries the conversation and the message,
 * is created whether or not the conversation is muted, and respects the Mentions preference like any other.
 */
export async function applyMentions(
  tx: Tx,
  source: MentionSource,
  ids: readonly string[],
  now: Date,
  outbox?: Outbox,
): Promise<Set<string>> {
  const where = and(eq(mentions.sourceType, source.type), eq(mentions.sourceId, source.id))
  const had = new Set((await tx.select({ id: mentions.userId }).from(mentions).where(where)).map((r) => r.id))
  const next = new Set(ids)
  const added = [...next].filter((id) => !had.has(id))
  const removed = [...had].filter((id) => !next.has(id))

  if (removed.length > 0) {
    await tx.delete(mentions).where(and(where, inArray(mentions.userId, removed)))
    const dropped = await tx
      .delete(notifications)
      .where(
        and(
          eq(notifications.type, 'mention'),
          inArray(notifications.recipientId, removed),
          ...(source.type === 'message'
            ? [eq(notifications.messageId, source.id)]
            : [
                eq(notifications.postId, source.postId),
                source.type === 'comment' ? eq(notifications.commentId, source.id) : isNull(notifications.commentId),
              ]),
          isNull(notifications.readAt),
        ),
      )
      .returning({ recipientId: notifications.recipientId })
    for (const { recipientId } of dropped) outbox?.alertChanged(recipientId)
  }
  const alerted = new Set<string>()
  if (added.length > 0) {
    await tx.insert(mentions).values(added.map((userId) => ({ sourceType: source.type, sourceId: source.id, userId })))
    for (const recipientId of added) {
      const sent = await notify(
        tx,
        {
          recipientId,
          type: 'mention',
          actorId: source.authorId,
          ...(source.type === 'message'
            ? { conversationId: source.conversationId, messageId: source.id }
            : { postId: source.postId, ...(source.type === 'comment' ? { commentId: source.id } : {}) }),
        },
        now,
        outbox,
      )
      if (sent) alerted.add(recipientId)
    }
  }
  return alerted
}

/**
 * `resolveMentions` then `applyMentions`, for an edit of a row that exists. Returns the text to store. Call it with the
 * post, comment or message row locked, so two edits of one source never diff against the same stored mentions. `allowed` is
 * for a message (`mentionableIn`).
 */
export async function syncMentions(
  tx: Tx,
  source: MentionSource,
  stored: string,
  now: Date,
  outbox?: Outbox,
  allowed?: ReadonlySet<string>,
): Promise<string> {
  const { text, ids } = await resolveMentions(tx, source.type, stored, allowed)
  await applyMentions(tx, source, ids, now, outbox)
  return text
}

/** Deletes the mention rows of one post and of all its comments. `mentions.source_id` has no foreign key, so a post delete calls this itself. */
export async function deletePostMentions(tx: Tx, postId: string): Promise<void> {
  await tx
    .delete(mentions)
    .where(
      or(
        and(eq(mentions.sourceType, 'post'), eq(mentions.sourceId, postId)),
        and(eq(mentions.sourceType, 'comment'), inArray(mentions.sourceId, tx.select({ id: comments.id }).from(comments).where(eq(comments.postId, postId)))),
      ),
    )
}

/** Deletes the mention rows of one comment. Its alerts go with it through the `notifications.comment_id` cascade. */
export async function deleteCommentMentions(tx: Tx, commentId: string): Promise<void> {
  await tx.delete(mentions).where(and(eq(mentions.sourceType, 'comment'), eq(mentions.sourceId, commentId)))
}

/**
 * A deleted message mentions nobody: deletes its mention rows and the alerts about it that were not read (a read one stays,
 * and opens the conversation where the message now reads "Message deleted"). Each person who lost an alert gets `alert.changed`.
 */
export async function deleteMessageMentions(tx: Tx, messageId: string, outbox?: Outbox): Promise<void> {
  await tx.delete(mentions).where(and(eq(mentions.sourceType, 'message'), eq(mentions.sourceId, messageId)))
  const dropped = await tx
    .delete(notifications)
    .where(and(eq(notifications.type, 'mention'), eq(notifications.messageId, messageId), isNull(notifications.readAt)))
    .returning({ recipientId: notifications.recipientId })
  for (const { recipientId } of dropped) outbox?.alertChanged(recipientId)
}

/** Deletes mention rows whose post or comment is gone (a bulk delete such as `unseed` or a user's cascade). */
export async function sweepMentions(tx: Tx): Promise<void> {
  await tx
    .delete(mentions)
    .where(
      or(
        and(eq(mentions.sourceType, 'post'), sql`${mentions.sourceId} not in (select ${posts.id} from ${posts})`),
        and(eq(mentions.sourceType, 'comment'), sql`${mentions.sourceId} not in (select ${comments.id} from ${comments})`),
        and(eq(mentions.sourceType, 'message'), sql`${mentions.sourceId} not in (select ${messages.id} from ${messages})`),
      ),
    )
}
