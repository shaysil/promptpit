// What members do with a listing (PLAN MK.6, MK-spec §3, §4): save it, rate and review it, use it, and the admin's review delete.
// A listing is its post, so every write locks the post row (`lockPost`) and recounts the counter from the rows, like likes: the
// counters can't drift. Alerts (`listing_saved` grouped, `listing_reviewed` one for each person) and the `listing.changed` live
// event are written through the caller's transaction and an `Outbox`, sent after the commit. Server-only; takes an injected Db.
//
// Lock order (locks.ts): the person (`lockPerson`, only where a rate limit counts) before the post. `use` takes no lock: its
// only write is one insert on the pair key and an atomic `used_count + 1` of the listing row.
import { and, desc, eq, lt, sql } from 'drizzle-orm'
import { DataError } from '../../../shared/domain/errors.ts'
import { newId } from '../../../shared/domain/ids.ts'
import type { ListingUseVia, Stars } from '../../../shared/domain/types.ts'
import type { ListingWire, RatingResult, RatingsPageWire, SaveResult } from '../../../shared/market-api.ts'
import { MARKET, RATE_MARKET } from '../../../shared/rules/market.ts'
import type { SessionUser } from '../../_auth/session.ts'
import type { Db, DbOrTx, Tx } from '../../_db/client.ts'
import { toListing, toUser } from '../../_db/mappers.ts'
import { listingRatings, listingSaves, listingUses, listings, marketActions, posts, profiles, user } from '../../_db/schema.ts'
import type { MemoryLimiter } from '../../_lib/memory-rate.ts'
import { Outbox } from '../../_realtime/publisher.ts'
import type { RouteDeps } from '../routes/deps.ts'
import { decodeCursor, encodeCursor } from './market.ts'
import { flushOutbox, notify, retract } from './events.ts'
import { lockPerson, lockPost } from './locks.ts'

const DAY_MS = 86_400_000

export interface EngagementOpts {
  now?: () => Date
  hub?: RouteDeps['hub']
  /** The use limit (60 a minute, in memory, one process). Absent: no limit (tests of other things). */
  useLimiter?: MemoryLimiter
}

const own = () => new DataError('forbidden', 'You cannot do this to your own listing', 'own_listing')
const gone = () => new DataError('not_found', 'Listing not found')

export function createListingEngagementServer(db: Db, opts: EngagementOpts = {}) {
  const now = () => opts.now?.() ?? new Date()

  /**
   * The post is locked, the listing exists, the caller is not its author (`own_listing`) and it is in the market (others get
   * `not_found` for an unlisted one). Returns the author, the recipient of the alerts.
   */
  async function engageable(tx: Tx, me: SessionUser, postId: string): Promise<string> {
    const post = await lockPost(tx, postId)
    const [row] = await tx.select({ unlistedAt: listings.unlistedAt }).from(listings).where(eq(listings.postId, postId))
    if (!row) throw gone()
    if (post.authorId === me.userId) throw own()
    if (row.unlistedAt !== null) throw gone()
    return post.authorId
  }

  async function recountSaves(tx: Tx, postId: string): Promise<number> {
    const [row] = await tx
      .update(listings)
      .set({ saveCount: sql`(select count(*)::int from ${listingSaves} where ${listingSaves.postId} = ${postId})` })
      .where(eq(listings.postId, postId))
      .returning({ n: listings.saveCount })
    return row?.n ?? 0
  }

  async function recountRatings(tx: Tx, postId: string): Promise<RatingResult> {
    const [row] = await tx
      .update(listings)
      .set({
        ratingCount: sql`(select count(*)::int from ${listingRatings} where ${listingRatings.postId} = ${postId})`,
        ratingSum: sql`(select coalesce(sum(${listingRatings.stars}), 0)::int from ${listingRatings} where ${listingRatings.postId} = ${postId})`,
      })
      .where(eq(listings.postId, postId))
      .returning({ ratingCount: listings.ratingCount, ratingSum: listings.ratingSum })
    return row ?? { ratingCount: 0, ratingSum: 0 }
  }

  /**
   * Counts one rating write of `userId` against the limit (30 in 10 minutes, from the `market_actions` log) and logs it. The
   * person is locked by the caller so the count is exact. Log rows older than a day are removed here.
   */
  async function takeRatingSlot(tx: Tx, userId: string, at: Date): Promise<void> {
    const { max, windowMin } = RATE_MARKET.ratings
    const since = new Date(at.getTime() - windowMin * 60_000)
    const [recent] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(marketActions)
      .where(and(eq(marketActions.userId, userId), eq(marketActions.kind, 'rating'), sql`${marketActions.createdAt} > ${since}`))
    if ((recent?.n ?? 0) >= max) throw new DataError('rate_limited', 'You are rating too fast. Try again in a few minutes.')
    await tx.insert(marketActions).values({ id: newId(), userId, kind: 'rating', createdAt: at })
    await tx.delete(marketActions).where(and(eq(marketActions.userId, userId), lt(marketActions.createdAt, new Date(at.getTime() - DAY_MS))))
  }

  /** A listing's page of readers: the author sees it unlisted, nobody else does. Throws `not_found`. */
  async function readable(tx: DbOrTx, me: SessionUser, postId: string) {
    const [row] = await tx
      .select({ listing: listings, authorId: posts.authorId })
      .from(listings)
      .innerJoin(posts, eq(posts.id, listings.postId))
      .where(eq(listings.postId, postId))
    if (!row || (row.listing.unlistedAt !== null && row.authorId !== me.userId)) throw gone()
    return row
  }

  async function setSaved(me: SessionUser, postId: string, saved: boolean): Promise<SaveResult> {
    const at = now()
    const outbox = new Outbox()
    const saveCount = await db.transaction(async (tx) => {
      const authorId = await engageable(tx, me, postId)
      let changed: boolean
      if (saved) {
        const inserted = await tx
          .insert(listingSaves)
          .values({ postId, userId: me.userId, createdAt: at })
          .onConflictDoNothing({ target: [listingSaves.postId, listingSaves.userId] })
          .returning({ userId: listingSaves.userId })
        changed = inserted.length > 0
      } else {
        const removed = await tx
          .delete(listingSaves)
          .where(and(eq(listingSaves.postId, postId), eq(listingSaves.userId, me.userId)))
          .returning({ userId: listingSaves.userId })
        changed = removed.length > 0
      }
      const count = await recountSaves(tx, postId)
      if (changed) {
        if (saved) await notify(tx, { recipientId: authorId, type: 'listing_saved', actorId: me.userId, postId }, at, outbox)
        else await retract(tx, { recipientId: authorId, type: 'listing_saved', postId, actorId: me.userId }, outbox)
        outbox.addExcept(me.userId, { t: 'listing.changed', postId })
      }
      return count
    })
    await flushOutbox(db, opts, outbox)
    return { saved, saveCount }
  }

  return {
    /** `GET listings/:id`: the listing with the viewer's own save and rating. Unlisted: the author only (others get `not_found`). */
    async get(me: SessionUser, postId: string): Promise<ListingWire> {
      const { listing, authorId } = await readable(db, me, postId)
      const wire: ListingWire = { ...toListing(listing), listed: listing.unlistedAt === null, viewerSaved: false }
      if (authorId === me.userId) return wire // the author never saves or rates their own listing
      const [saved] = await db
        .select({ userId: listingSaves.userId })
        .from(listingSaves)
        .where(and(eq(listingSaves.postId, postId), eq(listingSaves.userId, me.userId)))
      const [rating] = await db
        .select({ stars: listingRatings.stars, review: listingRatings.review })
        .from(listingRatings)
        .where(and(eq(listingRatings.postId, postId), eq(listingRatings.userId, me.userId)))
      return {
        ...wire,
        viewerSaved: saved !== undefined,
        ...(rating ? { viewerRating: { stars: rating.stars as Stars, ...(rating.review ? { review: rating.review } : {}) } } : {}),
      }
    },

    /** `PUT listings/:id/save`: idempotent. The author is `forbidden` (`own_listing`); an unlisted listing is `not_found`. */
    save: (me: SessionUser, postId: string) => setSaved(me, postId, true),
    /** `DELETE listings/:id/save`: idempotent; takes the person out of the unread save alert. */
    unsave: (me: SessionUser, postId: string) => setSaved(me, postId, false),

    /**
     * `PUT listings/:id/rating`: one rating per person, changeable (`edited_at` is set when stars or review change; the same rating
     * again changes nothing). At most 30 writes in 10 minutes. The author gets a `listing_reviewed` alert for a first rating and for
     * changed review text, removal included (their unread alert from this person is replaced; the new one shows the current stars); a stars-only change makes none.
     */
    async rate(me: SessionUser, postId: string, input: { stars: Stars; review?: string }): Promise<RatingResult> {
      const at = now()
      const outbox = new Outbox()
      const review = input.review ?? null
      const result = await db.transaction(async (tx) => {
        await lockPerson(tx, me.userId)
        const authorId = await engageable(tx, me, postId)
        await takeRatingSlot(tx, me.userId, at)
        const [existing] = await tx
          .select()
          .from(listingRatings)
          .where(and(eq(listingRatings.postId, postId), eq(listingRatings.userId, me.userId)))
        if (existing && existing.stars === input.stars && (existing.review ?? null) === review) {
          const [totals] = await tx.select({ ratingCount: listings.ratingCount, ratingSum: listings.ratingSum }).from(listings).where(eq(listings.postId, postId))
          return totals ?? { ratingCount: 0, ratingSum: 0 }
        }
        if (existing) {
          await tx
            .update(listingRatings)
            .set({ stars: input.stars, review, editedAt: at })
            .where(and(eq(listingRatings.postId, postId), eq(listingRatings.userId, me.userId)))
        } else {
          await tx.insert(listingRatings).values({ postId, userId: me.userId, stars: input.stars, review, createdAt: at })
        }
        const totals = await recountRatings(tx, postId)
        if (!existing || (existing.review ?? null) !== review) {
          const event = { recipientId: authorId, postId, actorId: me.userId }
          await retract(tx, { ...event, type: 'listing_reviewed' }, outbox)
          await notify(tx, { ...event, type: 'listing_reviewed' }, at, outbox)
        }
        outbox.addExcept(me.userId, { t: 'listing.changed', postId })
        return totals
      })
      await flushOutbox(db, opts, outbox)
      return result
    },

    /** `DELETE listings/:id/rating`: removes the person's own rating (none is fine) and retracts its unread alert. */
    async unrate(me: SessionUser, postId: string): Promise<RatingResult> {
      const outbox = new Outbox()
      const result = await db.transaction(async (tx) => {
        const authorId = await engageable(tx, me, postId)
        const removed = await tx
          .delete(listingRatings)
          .where(and(eq(listingRatings.postId, postId), eq(listingRatings.userId, me.userId)))
          .returning({ userId: listingRatings.userId })
        const totals = await recountRatings(tx, postId)
        if (removed.length > 0) {
          await retract(tx, { recipientId: authorId, type: 'listing_reviewed', postId, actorId: me.userId }, outbox)
          outbox.addExcept(me.userId, { t: 'listing.changed', postId })
        }
        return totals
      })
      await flushOutbox(db, opts, outbox)
      return result
    },

    /** `DELETE listings/:id/ratings/:userId`: the admin removes a whole rating (MK ruling 6), listed or not. `not_found` when it is not there. */
    async removeRating(me: SessionUser, postId: string, raterId: string): Promise<void> {
      if (me.role !== 'admin') throw new DataError('forbidden', 'Only an admin can remove a review')
      const outbox = new Outbox()
      await db.transaction(async (tx) => {
        const post = await lockPost(tx, postId)
        const removed = await tx
          .delete(listingRatings)
          .where(and(eq(listingRatings.postId, postId), eq(listingRatings.userId, raterId)))
          .returning({ userId: listingRatings.userId })
        if (removed.length === 0) throw new DataError('not_found', 'Review not found')
        await recountRatings(tx, postId)
        await retract(tx, { recipientId: post.authorId, type: 'listing_reviewed', postId, actorId: raterId }, outbox)
        outbox.addExcept(me.userId, { t: 'listing.changed', postId })
      })
      await flushOutbox(db, opts, outbox)
    },

    /** `GET listings/:id/ratings`: the reviews, newest first, 20 a page (an offset cursor; the client dedupes by person). */
    async ratings(me: SessionUser, postId: string, cursor?: string): Promise<RatingsPageWire> {
      await readable(db, me, postId)
      const offset = cursor === undefined ? 0 : decodeCursor(cursor)
      const size = MARKET.ratingsPageSize
      const rows = await db
        .select({ r: listingRatings, u: user, p: profiles })
        .from(listingRatings)
        .innerJoin(user, eq(user.id, listingRatings.userId))
        .innerJoin(profiles, eq(profiles.userId, listingRatings.userId))
        .where(eq(listingRatings.postId, postId))
        .orderBy(desc(listingRatings.createdAt), desc(listingRatings.userId))
        .limit(size + 1)
        .offset(offset)
      return {
        items: rows.slice(0, size).map(({ r, u, p }) => ({
          postId,
          user: toUser(u, p),
          stars: r.stars as Stars,
          ...(r.review ? { review: r.review } : {}),
          createdAt: r.createdAt.toISOString(),
          ...(r.editedAt ? { editedAt: r.editedAt.toISOString() } : {}),
        })),
        nextCursor: rows.length > size ? encodeCursor(offset + size) : null,
      }
    },

    /**
     * `POST listings/:id/use`: records the person's FIRST use (`on conflict do nothing`; `used_count + 1` only when a row went in),
     * so a repeat, a second tab or a concurrent first use counts once. The author and an unlisted listing record nothing. Over 60
     * a minute (in memory) is `rate_limited` before anything is read.
     */
    async use(me: SessionUser, postId: string, via: ListingUseVia): Promise<void> {
      if (opts.useLimiter && !opts.useLimiter.hit(me.userId)) throw new DataError('rate_limited', 'Too many requests. Try again in a minute.')
      const at = now()
      const outbox = new Outbox()
      await db.transaction(async (tx) => {
        const [row] = await tx
          .select({ authorId: posts.authorId, unlistedAt: listings.unlistedAt })
          .from(listings)
          .innerJoin(posts, eq(posts.id, listings.postId))
          .where(eq(listings.postId, postId))
          // Key share on the rows: a post delete that races this use waits for it (or has won, and this is `not_found`), so the
          // insert below can't hit a vanished post (a foreign-key error).
          .for('key share')
        if (!row) throw gone()
        if (row.authorId === me.userId || row.unlistedAt !== null) return
        const inserted = await tx
          .insert(listingUses)
          .values({ postId, userId: me.userId, via, firstAt: at })
          .onConflictDoNothing({ target: [listingUses.postId, listingUses.userId] })
          .returning({ userId: listingUses.userId })
        if (inserted.length === 0) return
        await tx.update(listings).set({ usedCount: sql`${listings.usedCount} + 1` }).where(eq(listings.postId, postId))
        outbox.addExcept(me.userId, { t: 'listing.changed', postId })
      })
      await flushOutbox(db, opts, outbox)
    },
  }
}
export type ListingEngagementServer = ReturnType<typeof createListingEngagementServer>
