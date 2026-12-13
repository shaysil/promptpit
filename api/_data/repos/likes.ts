// Likes on the server (PLAN M2.8, SPEC §6.7, §6.10). Liking and unliking are idempotent. Server-only; takes an injected Db.
import { and, desc, eq } from 'drizzle-orm'
import { LIST_MAX } from '../../../shared/data-api.ts'
import { DataError } from '../../../shared/domain/errors.ts'
import type { User } from '../../../shared/domain/types.ts'
import type { SessionUser } from '../../_auth/session.ts'
import type { Db } from '../../_db/client.ts'
import { toUser } from '../../_db/mappers.ts'
import { likes, posts, profiles, user } from '../../_db/schema.ts'
import { Outbox } from '../../_realtime/publisher.ts'
import type { RouteDeps } from '../routes/deps.ts'
import { flushOutbox, notify, retract } from './events.ts'
import { lockPost, postCounts, recountLikes } from './locks.ts'

export function createLikesServer(db: Db, opts: { now?: () => Date; hub?: RouteDeps['hub'] } = {}) {
  const now = () => opts.now?.() ?? new Date()

  return {
    /**
     * Likes the post (a second like by the same person changes nothing) and returns the new count. The post row is
     * locked, so concurrent likes, unlikes and comments on it run one at a time and the count equals the rows. A like that
     * changes something publishes `post.counts` (and `alert.changed` to the author) after the commit (RC.10).
     */
    async like(me: SessionUser, postId: string): Promise<number> {
      const at = now()
      const outbox = new Outbox()
      const count = await db.transaction(async (tx) => {
        const post = await lockPost(tx, postId)
        const inserted = await tx
          .insert(likes)
          .values({ postId, userId: me.userId, createdAt: at, isSeed: false })
          .onConflictDoNothing({ target: [likes.postId, likes.userId] })
          .returning({ userId: likes.userId })
        const count = await recountLikes(tx, postId)
        if (inserted.length > 0) {
          await notify(tx, { recipientId: post.authorId, type: 'like', actorId: me.userId, postId }, at, outbox)
          outbox.add({ t: 'post.counts', postId, ...(await postCounts(tx, postId)), actorId: me.userId })
        }
        return count
      })
      await flushOutbox(db, opts, outbox)
      return count
    },

    /** Removes the like (none to remove is fine), takes the person out of the unread like alert and returns the new count. */
    async unlike(me: SessionUser, postId: string): Promise<number> {
      const outbox = new Outbox()
      const count = await db.transaction(async (tx) => {
        const post = await lockPost(tx, postId)
        const removed = await tx
          .delete(likes)
          .where(and(eq(likes.postId, postId), eq(likes.userId, me.userId)))
          .returning({ userId: likes.userId })
        const count = await recountLikes(tx, postId)
        if (removed.length > 0) {
          await retract(tx, { recipientId: post.authorId, type: 'like', postId, actorId: me.userId }, outbox)
          outbox.add({ t: 'post.counts', postId, ...(await postCounts(tx, postId)), actorId: me.userId })
        }
        return count
      })
      await flushOutbox(db, opts, outbox)
      return count
    },

    async hasLiked(me: SessionUser, postId: string): Promise<boolean> {
      const [post] = await db.select({ id: posts.id }).from(posts).where(eq(posts.id, postId))
      if (!post) throw new DataError('not_found', 'Post not found')
      const [row] = await db.select({ id: likes.userId }).from(likes).where(and(eq(likes.postId, postId), eq(likes.userId, me.userId)))
      return row !== undefined
    },

    /** Who likes the post, newest like first, at most `LIST_MAX`. */
    async likers(postId: string): Promise<User[]> {
      const [post] = await db.select({ id: posts.id }).from(posts).where(eq(posts.id, postId))
      if (!post) throw new DataError('not_found', 'Post not found')
      const rows = await db
        .select({ u: user, p: profiles })
        .from(likes)
        .innerJoin(user, eq(user.id, likes.userId))
        .innerJoin(profiles, eq(profiles.userId, likes.userId))
        .where(eq(likes.postId, postId))
        .orderBy(desc(likes.createdAt), desc(likes.userId))
        .limit(LIST_MAX)
      return rows.map((r) => toUser(r.u, r.p))
    },
  }
}
export type LikesServer = ReturnType<typeof createLikesServer>
