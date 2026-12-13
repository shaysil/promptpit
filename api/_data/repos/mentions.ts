// @mentions on the server (IM-spec §4, §5). A caption or comment holds `<@USER_ID>` tokens. Before it is saved the
// server keeps the first 10 tokens of people who exist and turns every other token into plain `@handle` / `@unknown`
// text (`capMentions`), so a dropped token can never alert anyone later. The `mentions` table holds who each post or
// comment mentions: an edit is diffed against it, so only people ADDED by the edit get an alert, and a person REMOVED by
// it loses the alert they have not read. Every function takes the caller's transaction. Server-only.
import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm'
import { DataError } from '../../../shared/domain/errors.ts'
import { LIMITS } from '../../../shared/domain/limits.ts'
import { capMentions, displayLength, mentionIds } from '../../../shared/rules/mentions.ts'
import type { Tx } from '../../_db/client.ts'
import { comments, mentions, notifications, posts, profiles } from '../../_db/schema.ts'
import type { Outbox } from '../../_realtime/publisher.ts'
import { notify } from './events.ts'

export interface MentionSource {
  type: 'post' | 'comment'
  id: string
  postId: string
  authorId: string
}

/** The text a source holds: a post's caption or a comment. Its limit counts each mention as `@handle`. */
const LIMIT = { post: LIMITS.caption, comment: LIMITS.comment } as const

/**
 * The text to store and the people it mentions (each once, in order). Invalid tokens (an id that is nobody's, or past
 * the 10th) are already plain text in `text`. A text longer than the limit once mentions show as `@handle` is `invalid`
 * (`too_big`), the exact check behind the schema's `floorLength`. Reads only; call it before the insert or update.
 */
export async function resolveMentions(tx: Tx, type: MentionSource['type'], stored: string): Promise<{ text: string; ids: string[] }> {
  const wanted = [...new Set(mentionIds(stored))]
  const handles = new Map<string, string>()
  if (wanted.length > 0) {
    const rows = await tx.select({ id: profiles.userId, handle: profiles.handle }).from(profiles).where(inArray(profiles.userId, wanted))
    for (const row of rows) handles.set(row.id, row.handle)
  }
  const handleOf = (id: string) => handles.get(id)
  const text = capMentions(stored, (id) => handles.has(id), handleOf)
  if (displayLength(text, handleOf) > LIMIT[type]) throw new DataError('invalid', 'too_big')
  return { text, ids: [...new Set(mentionIds(text))] }
}

/**
 * Writes the source's mentions after the post or comment row exists: the added people get a `mention` alert (never
 * grouped; none for the author themselves or someone with mentions off), the removed people lose the alert they have
 * not read (a read one stays). Returns the people who now have an alert from this call. With an `outbox`, each person whose
 * alerts changed gets `alert.changed` after the commit (RC.10).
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
          eq(notifications.postId, source.postId),
          source.type === 'comment' ? eq(notifications.commentId, source.id) : isNull(notifications.commentId),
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
          postId: source.postId,
          ...(source.type === 'comment' ? { commentId: source.id } : {}),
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
 * post or comment row locked, so two edits of one source never diff against the same stored mentions.
 */
export async function syncMentions(tx: Tx, source: MentionSource, stored: string, now: Date, outbox?: Outbox): Promise<string> {
  const { text, ids } = await resolveMentions(tx, source.type, stored)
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

/** Deletes mention rows whose post or comment is gone (a bulk delete such as `unseed` or a user's cascade). */
export async function sweepMentions(tx: Tx): Promise<void> {
  await tx
    .delete(mentions)
    .where(
      or(
        and(eq(mentions.sourceType, 'post'), sql`${mentions.sourceId} not in (select ${posts.id} from ${posts})`),
        and(eq(mentions.sourceType, 'comment'), sql`${mentions.sourceId} not in (select ${comments.id} from ${comments})`),
      ),
    )
}
