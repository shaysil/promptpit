// Likes on the server (PLAN M2.8, SPEC §6.7, §6.10). Liking and unliking are idempotent. Server-only; takes an injected Db.
import { and, desc, eq, ne } from 'drizzle-orm'
import { LIST_MAX, type LikersWire, type LikeState } from '../../../shared/data-api.ts'
import { DataError } from '../../../shared/domain/errors.ts'
import { DEFAULT_REACTION, isReaction, type Reaction } from '../../../shared/rules/reactions.ts'
import type { SessionUser } from '../../_auth/session.ts'
import type { Db } from '../../_db/client.ts'
import { toUser } from '../../_db/mappers.ts'
import { likes, posts, profiles, user } from '../../_db/schema.ts'
import { Outbox } from '../../_realtime/publisher.ts'
import type { RouteDeps } from '../routes/deps.ts'
import { flushOutbox, notify, retract } from './events.ts'
import { lockPost, postCounts, reactionCounts, recountLikes } from './locks.ts'

/** What `like` answers: the new count, the caller's reaction and the post's top reactions (absent when only `like` exists). */
export interface ReactResult {
  likeCount: number
  reaction: Reaction
  topReactions?: Reaction[]
}

/** What `unlike` answers: the new count and the post's top reactions (absent when only `like` remains). */
export type UnlikeResult = Pick<ReactResult, 'likeCount' | 'topReactions'>

export function createLikesServer(db: Db, opts: { now?: () => Date; hub?: RouteDeps['hub'] } = {}) {
  const now = () => opts.now?.() ?? new Date()

  return {
    /**
     * Reacts to the post (`like` when no reaction is given; a plain like is the `like` reaction) and returns the new count, the
     * person's reaction and the post's top reactions. The post row is locked, so concurrent reactions, unlikes and comments on it
     * run one at a time, the person has at most one row and the count equals the rows. A new row alerts the author and publishes
     * `post.counts` (and `alert.changed`) after the commit (RC.10). Another reaction on an existing row changes only the reaction:
     * `created_at` stays, no alert is made or moved, and `post.counts` carries the new top reactions. The same reaction changes nothing.
     */
    async like(me: SessionUser, postId: string, reaction: Reaction = DEFAULT_REACTION): Promise<ReactResult> {
      const at = now()
      const outbox = new Outbox()
      const result: ReactResult = await db.transaction(async (tx) => {
        const post = await lockPost(tx, postId)
        const inserted = await tx
          .insert(likes)
          .values({ postId, userId: me.userId, reaction, createdAt: at, isSeed: false })
          .onConflictDoNothing({ target: [likes.postId, likes.userId] })
          .returning({ userId: likes.userId })
        let replaced = false
        if (inserted.length === 0) {
          const updated = await tx
            .update(likes)
            .set({ reaction })
            .where(and(eq(likes.postId, postId), eq(likes.userId, me.userId), ne(likes.reaction, reaction)))
            .returning({ userId: likes.userId })
          replaced = updated.length > 0
        }
        const likeCount = await recountLikes(tx, postId)
        const counts = await postCounts(tx, postId)
        if (inserted.length > 0) await notify(tx, { recipientId: post.authorId, type: 'like', actorId: me.userId, postId }, at, outbox)
        if (inserted.length > 0 || replaced) outbox.add({ t: 'post.counts', postId, ...counts, actorId: me.userId })
        // The post is locked, so whichever branch ran, the row now holds `reaction`.
        return { likeCount, reaction, ...(counts.reactions ? { topReactions: counts.reactions } : {}) }
      })
      await flushOutbox(db, opts, outbox)
      return result
    },

    /**
     * Removes the like or reaction (none to remove is fine), takes the person out of the unread like alert and returns the new count
     * and the post's top reactions (absent when only `like` reactions remain).
     */
    async unlike(me: SessionUser, postId: string): Promise<UnlikeResult> {
      const outbox = new Outbox()
      const result = await db.transaction(async (tx) => {
        const post = await lockPost(tx, postId)
        const removed = await tx
          .delete(likes)
          .where(and(eq(likes.postId, postId), eq(likes.userId, me.userId)))
          .returning({ userId: likes.userId })
        const likeCount = await recountLikes(tx, postId)
        const counts = await postCounts(tx, postId)
        if (removed.length > 0) {
          await retract(tx, { recipientId: post.authorId, type: 'like', postId, actorId: me.userId }, outbox)
          outbox.add({ t: 'post.counts', postId, ...counts, actorId: me.userId })
        }
        return { likeCount, ...(counts.reactions ? { topReactions: counts.reactions } : {}) }
      })
      await flushOutbox(db, opts, outbox)
      return result
    },

    /** Whether the caller reacted to the post, and with what. */
    async hasLiked(me: SessionUser, postId: string): Promise<LikeState> {
      const [post] = await db.select({ id: posts.id }).from(posts).where(eq(posts.id, postId))
      if (!post) throw new DataError('not_found', 'Post not found')
      const [row] = await db.select({ reaction: likes.reaction }).from(likes).where(and(eq(likes.postId, postId), eq(likes.userId, me.userId)))
      if (!row) return { liked: false }
      return { liked: true, reaction: isReaction(row.reaction) ? row.reaction : DEFAULT_REACTION }
    },

    /**
     * Who reacted to the post and how, newest first, at most `LIST_MAX` rows, and the number of people per reaction over every row
     * (the counts come from a grouped query, so they are right when the list is cut).
     */
    async likers(postId: string): Promise<LikersWire> {
      const [post] = await db.select({ id: posts.id }).from(posts).where(eq(posts.id, postId))
      if (!post) throw new DataError('not_found', 'Post not found')
      const rows = await db
        .select({ u: user, p: profiles, reaction: likes.reaction })
        .from(likes)
        .innerJoin(user, eq(user.id, likes.userId))
        .innerJoin(profiles, eq(profiles.userId, likes.userId))
        .where(eq(likes.postId, postId))
        .orderBy(desc(likes.createdAt), desc(likes.userId))
        .limit(LIST_MAX)
      return {
        items: rows.map((r) => ({ user: toUser(r.u, r.p), reaction: isReaction(r.reaction) ? r.reaction : DEFAULT_REACTION })),
        counts: await reactionCounts(db, postId),
      }
    },
  }
}
export type LikesServer = ReturnType<typeof createLikesServer>
