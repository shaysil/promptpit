// Comments on the server (PLAN M2.8, SPEC §6.4.3, §6.10, §6.12). Server-only; takes an injected Db.
import { and, desc, eq, gt, ne, sql } from 'drizzle-orm'
import { LIST_MAX } from '../../../shared/data-api.ts'
import { commentBodySchema } from '../../../shared/domain/schemas.ts'
import { DataError } from '../../../shared/domain/errors.ts'
import { newId } from '../../../shared/domain/ids.ts'
import type { Comment } from '../../../shared/domain/types.ts'
import { canDeleteComment, canEditComment } from '../../../shared/rules/permissions.ts'
import type { SessionUser } from '../../_auth/session.ts'
import type { Db, Tx } from '../../_db/client.ts'
import { toComment } from '../../_db/mappers.ts'
import { comments, notifications, posts } from '../../_db/schema.ts'
import { Outbox } from '../../_realtime/publisher.ts'
import type { RouteDeps } from '../routes/deps.ts'
import { flushOutbox, notify, RATE, retract } from './events.ts'
import { lockPerson, lockPost, postCounts, recountComments } from './locks.ts'
import { applyMentions, deleteCommentMentions, resolveMentions, syncMentions } from './mentions.ts'

const parseBody = (body: string): string => {
  const parsed = commentBodySchema.safeParse(body)
  if (!parsed.success) throw new DataError('invalid', parsed.error.issues[0]?.message ?? 'Invalid comment')
  return parsed.data
}

export function createCommentsServer(db: Db, opts: { now?: () => Date; hub?: RouteDeps['hub'] } = {}) {
  const now = () => opts.now?.() ?? new Date()
  /** The two events every comment change sends to everyone (RC.10); the client ignores its own `actorId`. */
  const changed = async (tx: Tx, outbox: Outbox, postId: string, actorId: string): Promise<void> => {
    outbox.add({ t: 'comment.changed', postId, actorId })
    outbox.add({ t: 'post.counts', postId, ...(await postCounts(tx, postId)), actorId })
  }

  return {
    /** The newest `latest` comments (default and most: `LIST_MAX`), oldest first. An unknown post is `not_found`. */
    async list(postId: string, latest: number = LIST_MAX): Promise<Comment[]> {
      const [post] = await db.select({ id: posts.id }).from(posts).where(eq(posts.id, postId))
      if (!post) throw new DataError('not_found', 'Post not found')
      if (!Number.isInteger(latest) || latest < 1) throw new DataError('invalid', 'Invalid count')
      const rows = await db
        .select()
        .from(comments)
        .where(eq(comments.postId, postId))
        .orderBy(desc(comments.createdAt), desc(comments.id))
        .limit(Math.min(latest, LIST_MAX))
      return rows.reverse().map(toComment)
    },

    /**
     * Validates, rate-limits per person, inserts, recounts the post and alerts its author, in one transaction. Mentioned
     * people get a `mention` alert; the post's author, when mentioned, gets that one and not the `comment` alert.
     */
    async add(me: SessionUser, postId: string, body: string): Promise<Comment> {
      const text = parseBody(body)
      const at = now()
      const outbox = new Outbox()
      const added = await db.transaction(async (tx) => {
        await lockPerson(tx, me.userId)
        const post = await lockPost(tx, postId)
        const since = new Date(at.getTime() - RATE.comments.windowMin * 60_000)
        const [recent] = await tx
          .select({ n: sql<number>`count(*)::int` })
          .from(comments)
          .where(and(eq(comments.authorId, me.userId), gt(comments.createdAt, since)))
        if ((recent?.n ?? 0) >= RATE.comments.max) throw new DataError('rate_limited', 'You are commenting too fast. Try again in a few minutes.')
        const mentioned = await resolveMentions(tx, 'comment', text)
        const id = newId()
        const [row] = await tx
          .insert(comments)
          .values({ id, postId, authorId: me.userId, body: mentioned.text, createdAt: at, isSeed: false })
          .returning()
        if (!row) throw new DataError('server', 'Insert failed')
        await recountComments(tx, postId)
        const alerted = await applyMentions(tx, { type: 'comment', id, postId, authorId: me.userId }, mentioned.ids, at, outbox)
        if (!alerted.has(post.authorId)) await notify(tx, { recipientId: post.authorId, type: 'comment', actorId: me.userId, postId }, at, outbox)
        await changed(tx, outbox, postId, me.userId)
        return toComment(row)
      })
      await flushOutbox(db, opts, outbox)
      return added
    },

    /**
     * Author only (not even an admin). Sets `edited_at`, unless the trimmed body is the stored one. Mentions the edit adds
     * alert their person; mentions it removes delete the alert they have not read.
     */
    async edit(me: SessionUser, id: string, body: string): Promise<Comment> {
      const text = parseBody(body)
      const at = now()
      const outbox = new Outbox()
      // Lock order post, then comment: the same as `remove`, so the two never wait for each other. The post is found first, unlocked.
      const [known] = await db.select({ postId: comments.postId }).from(comments).where(eq(comments.id, id))
      if (!known) throw new DataError('not_found', 'Comment not found')
      const edited = await db.transaction(async (tx) => {
        await lockPost(tx, known.postId)
        const [row] = await tx.select().from(comments).where(eq(comments.id, id)).for('no key update')
        if (!row) throw new DataError('not_found', 'Comment not found')
        if (!canEditComment({ id: me.userId, role: me.role }, toComment(row))) throw new DataError('forbidden', 'Only the author can edit a comment')
        const stored = await syncMentions(tx, { type: 'comment', id, postId: row.postId, authorId: row.authorId }, text, at, outbox)
        if (stored === row.body) return toComment(row)
        const [updated] = await tx.update(comments).set({ body: stored, editedAt: at }).where(eq(comments.id, id)).returning()
        if (!updated) throw new DataError('not_found', 'Comment not found')
        // The counters are read with the post locked: the event carries what is stored, though an edit moves no counter.
        await changed(tx, outbox, row.postId, me.userId)
        return toComment(updated)
      })
      await flushOutbox(db, opts, outbox)
      return edited
    },

    /**
     * The author or an admin. Recounts the post and, when the author has no other comment on it, takes them out of the
     * post owner's unread comment alert (an empty group is deleted).
     */
    async remove(me: SessionUser, id: string): Promise<void> {
      const [found] = await db.select().from(comments).where(eq(comments.id, id))
      if (!found) throw new DataError('not_found', 'Comment not found')
      if (!canDeleteComment({ id: me.userId, role: me.role }, toComment(found))) {
        throw new DataError('forbidden', 'Only the author or an admin can delete a comment')
      }
      const outbox = new Outbox()
      await db.transaction(async (tx) => {
        const post = await lockPost(tx, found.postId)
        // The comment row too (post, then comment): an edit that is adding a mention alert finishes first, and its alert is counted below.
        await tx.select({ id: comments.id }).from(comments).where(eq(comments.id, id)).for('update')
        // The mention alerts of the comment go with it (foreign key): their people get a new count.
        const mentioned = await tx.select({ id: notifications.recipientId }).from(notifications).where(eq(notifications.commentId, id))
        const deleted = await tx.delete(comments).where(eq(comments.id, id)).returning({ id: comments.id })
        if (deleted.length === 0) throw new DataError('not_found', 'Comment not found')
        for (const { id: recipientId } of mentioned) outbox.alertChanged(recipientId)
        await deleteCommentMentions(tx, id)
        await recountComments(tx, found.postId)
        const others = await tx
          .select({ id: comments.id })
          .from(comments)
          .where(and(eq(comments.postId, found.postId), eq(comments.authorId, found.authorId), ne(comments.id, id)))
          .limit(1)
        if (others.length === 0) {
          await retract(tx, { recipientId: post.authorId, type: 'comment', postId: found.postId, actorId: found.authorId }, outbox)
        }
        await changed(tx, outbox, found.postId, me.userId)
      })
      await flushOutbox(db, opts, outbox)
    },
  }
}
export type CommentsServer = ReturnType<typeof createCommentsServer>
