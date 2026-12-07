// Comments on the server (PLAN M2.8, SPEC §6.4.3, §6.10, §6.12). Server-only; takes an injected Db.
import { and, asc, desc, eq, gt, ne, sql } from 'drizzle-orm'
import { commentBodySchema } from '../../../shared/domain/schemas.ts'
import { DataError } from '../../../shared/domain/errors.ts'
import { newId } from '../../../shared/domain/ids.ts'
import type { Comment } from '../../../shared/domain/types.ts'
import { canDeleteComment, canEditComment } from '../../../shared/rules/permissions.ts'
import type { SessionUser } from '../../_auth/session.ts'
import type { Db } from '../../_db/client.ts'
import { toComment } from '../../_db/mappers.ts'
import { comments, posts } from '../../_db/schema.ts'
import { notify, RATE, retract } from './events.ts'
import { lockPerson, lockPost, recountComments } from './locks.ts'

const parseBody = (body: string): string => {
  const parsed = commentBodySchema.safeParse(body)
  if (!parsed.success) throw new DataError('invalid', parsed.error.issues[0]?.message ?? 'Invalid comment')
  return parsed.data
}

export function createCommentsServer(db: Db, opts: { now?: () => Date } = {}) {
  const now = () => opts.now?.() ?? new Date()

  return {
    /** Oldest first; with `latest`, only the newest N (still oldest first). An unknown post is `not_found`. */
    async list(postId: string, latest?: number): Promise<Comment[]> {
      const [post] = await db.select({ id: posts.id }).from(posts).where(eq(posts.id, postId))
      if (!post) throw new DataError('not_found', 'Post not found')
      if (latest === undefined) {
        const rows = await db.select().from(comments).where(eq(comments.postId, postId)).orderBy(asc(comments.createdAt), asc(comments.id))
        return rows.map(toComment)
      }
      if (!Number.isInteger(latest) || latest < 1) throw new DataError('invalid', 'Invalid count')
      const rows = await db
        .select()
        .from(comments)
        .where(eq(comments.postId, postId))
        .orderBy(desc(comments.createdAt), desc(comments.id))
        .limit(latest)
      return rows.reverse().map(toComment)
    },

    /** Validates, rate-limits per person, inserts, recounts the post and alerts its author, in one transaction. */
    async add(me: SessionUser, postId: string, body: string): Promise<Comment> {
      const text = parseBody(body)
      const at = now()
      return db.transaction(async (tx) => {
        await lockPerson(tx, me.userId)
        const post = await lockPost(tx, postId)
        const since = new Date(at.getTime() - RATE.comments.windowMin * 60_000)
        const [recent] = await tx
          .select({ n: sql<number>`count(*)::int` })
          .from(comments)
          .where(and(eq(comments.authorId, me.userId), gt(comments.createdAt, since)))
        if ((recent?.n ?? 0) >= RATE.comments.max) throw new DataError('rate_limited', 'You are commenting too fast. Try again in a few minutes.')
        const [row] = await tx
          .insert(comments)
          .values({ id: newId(), postId, authorId: me.userId, body: text, createdAt: at, isSeed: false })
          .returning()
        if (!row) throw new DataError('server', 'Insert failed')
        await recountComments(tx, postId)
        await notify(tx, { recipientId: post.authorId, type: 'comment', actorId: me.userId, postId }, at)
        return toComment(row)
      })
    },

    /** Author only (not even an admin). Sets `edited_at`. */
    async edit(me: SessionUser, id: string, body: string): Promise<Comment> {
      const text = parseBody(body)
      const [row] = await db.select().from(comments).where(eq(comments.id, id))
      if (!row) throw new DataError('not_found', 'Comment not found')
      if (!canEditComment({ id: me.userId, role: me.role }, toComment(row))) throw new DataError('forbidden', 'Only the author can edit a comment')
      const [updated] = await db
        .update(comments)
        .set({ body: text, editedAt: now() })
        .where(and(eq(comments.id, id), eq(comments.authorId, me.userId)))
        .returning()
      if (!updated) throw new DataError('not_found', 'Comment not found')
      return toComment(updated)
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
      await db.transaction(async (tx) => {
        const post = await lockPost(tx, found.postId)
        const deleted = await tx.delete(comments).where(eq(comments.id, id)).returning({ id: comments.id })
        if (deleted.length === 0) throw new DataError('not_found', 'Comment not found')
        await recountComments(tx, found.postId)
        const others = await tx
          .select({ id: comments.id })
          .from(comments)
          .where(and(eq(comments.postId, found.postId), eq(comments.authorId, found.authorId), ne(comments.id, id)))
          .limit(1)
        if (others.length === 0) {
          await retract(tx, { recipientId: post.authorId, type: 'comment', postId: found.postId, actorId: found.authorId })
        }
      })
    },
  }
}
export type CommentsServer = ReturnType<typeof createCommentsServer>
