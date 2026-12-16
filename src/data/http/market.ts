// The code market over HTTP (PLAN MK.8, MK-spec "Client"). Save, rate and unrate show their change in every cached copy of the
// listing before the server answers (its own query, the market lists, Popular) and take it back when the server refuses.
import type { InfiniteData } from '@tanstack/react-query'
import { DataError } from '@shared/domain/errors.ts'
import type { Stars } from '@shared/domain/types.ts'
import { MARKET_ROUTES, type ListingWire, type MarketCardWire, type MarketPageWire, type RatingResult, type SaveResult } from '@shared/market-api.ts'
import type { MarketRepo } from '../repos'
import type { HttpContext } from './context'
import { keys, patchPost } from './keys'
import * as wire from './wire'

type Patch = (listing: ListingWire) => ListingWire
type Rating = { stars: Stars; review?: string }

/** `listing` with the person's rating changed to `to` (none: removed), and the totals moved by the difference. */
function withRating(listing: ListingWire, to: Rating | undefined): ListingWire {
  const from = listing.viewerRating
  const { viewerRating: _old, ...rest } = listing
  return {
    ...rest,
    ratingCount: Math.max(0, listing.ratingCount + (to ? 1 : 0) - (from ? 1 : 0)),
    ratingSum: Math.max(0, listing.ratingSum + (to?.stars ?? 0) - (from?.stars ?? 0)),
    ...(to ? { viewerRating: to } : {}),
  }
}

export function createMarket(ctx: HttpContext): MarketRepo {
  const { queryClient } = ctx

  /** Applies `patch` to every cached copy of one listing. A copy that is not cached is not made. */
  function patchListing(postId: string, patch: Patch): void {
    queryClient.setQueryData<ListingWire>(keys.listing(postId), (listing) => listing && patch(listing))
    const card = (c: MarketCardWire): MarketCardWire => (c.postId === postId ? { ...c, listing: patch(c.listing) } : c)
    queryClient.setQueriesData<InfiniteData<MarketPageWire>>(
      { queryKey: keys.marketLists },
      (data) => data && { ...data, pages: data.pages.map((page) => ({ ...page, items: page.items.map(card) })) },
    )
    queryClient.setQueriesData<MarketCardWire[]>({ queryKey: keys.marketPopular }, (items) => items?.map(card))
  }

  /** One cached copy of a listing, the person's own query first. */
  function copyOf(postId: string): ListingWire | undefined {
    const own = queryClient.getQueryData<ListingWire>(keys.listing(postId))
    if (own) return own
    for (const [, data] of queryClient.getQueriesData<InfiniteData<MarketPageWire>>({ queryKey: keys.marketLists })) {
      const found = data?.pages.flatMap((page) => page.items).find((c) => c.postId === postId)
      if (found) return found.listing
    }
    return queryClient.getQueryData<MarketCardWire[]>(keys.marketPopular)?.find((c) => c.postId === postId)?.listing
  }

  /** A read of the listing on its way would overwrite the change that is about to show: stop it (first loads are left alone). */
  const stopReads = (postId: string) =>
    Promise.all(
      [keys.listing(postId), keys.marketLists, keys.marketPopular].map((queryKey) =>
        queryClient.cancelQueries({ queryKey, predicate: (query) => query.state.data !== undefined }),
      ),
    )

  /** The lists and Popular read again the next time they are shown (an open one is not read again under the person's finger). */
  const staleLists = () => {
    void queryClient.invalidateQueries({ queryKey: keys.marketLists, refetchType: 'none' })
    void queryClient.invalidateQueries({ queryKey: keys.marketPopular, refetchType: 'none' })
  }

  // One request at a time for each listing and kind of change, so the server sees the taps in order.
  const chains = new Map<string, Promise<unknown>>()
  function serial<T>(key: string, run: () => Promise<T>): Promise<T> {
    const result = (chains.get(key) ?? Promise.resolve()).then(run, run)
    const tail = result.catch(() => undefined)
    chains.set(key, tail)
    void tail.then(() => chains.get(key) === tail && chains.delete(key))
    return result
  }

  /** What one burst of taps on one listing is doing: the last tap, the taps not yet answered and what the server last confirmed. */
  interface Burst {
    latest: number
    pending: number
    confirmed: { state: unknown } | undefined
  }
  const bursts = new Map<string, Burst>()
  let sequence = 0

  interface Steps<T, S> {
    /** The state a cached copy shows now (the server's, at the start of a burst). */
    read: (listing: ListingWire) => S
    /** The change this tap shows at once. */
    apply: Patch
    /** Shows a state the server confirmed (the way back after a refusal). */
    restore: (state: S) => Patch
    send: () => Promise<T>
    /** The state the server holds after this tap. */
    confirm: (answer: T) => S
    /** The totals and state of the server's answer. */
    settle: (answer: T) => Patch
  }

  /**
   * Shows `apply` now, sends the change, then shows the server's answer (`settle`), unless a later tap has taken over. A
   * refusal of the last tap shows the state the server last confirmed (the first one read before the burst, then each
   * answer); an earlier tap that fails changes nothing. A session that ended meanwhile gets no request and no write.
   */
  async function change<T, S>(postId: string, kind: 'save' | 'rate', steps: Steps<T, S>): Promise<T> {
    const epoch = ctx.session.epoch()
    const over = () => epoch !== ctx.session.epoch()
    const key = `${kind}:${postId}`
    const token = ++sequence
    let burst = bursts.get(key)
    if (!burst) {
      const copy = copyOf(postId)
      burst = { latest: token, pending: 0, confirmed: copy && { state: steps.read(copy) } }
      bursts.set(key, burst)
    }
    burst.latest = token
    burst.pending++
    const mine = () => !over() && burst.latest === token
    try {
      await stopReads(postId)
      if (!over()) {
        ctx.touch(`listing:${postId}`)
        patchListing(postId, steps.apply)
      }
      const answer = await serial(key, () =>
        over() ? Promise.reject(new DataError('unauthenticated')) : steps.send(),
      )
      if (!over()) {
        burst.confirmed = { state: steps.confirm(answer) }
        if (mine()) {
          ctx.touch(`listing:${postId}`)
          patchListing(postId, steps.settle(answer))
        }
        staleLists()
      }
      return answer
    } catch (error) {
      if (mine() && burst.confirmed) patchListing(postId, steps.restore(burst.confirmed.state as S))
      // The listing is gone or not the person's to touch: this copy is out of date.
      if (!over() && error instanceof DataError && (error.code === 'not_found' || error.code === 'forbidden')) {
        void queryClient.invalidateQueries({ queryKey: keys.listing(postId) })
        staleLists()
      }
      throw error
    } finally {
      if (--burst.pending === 0 && bursts.get(key) === burst) bursts.delete(key)
    }
  }

  /** A read that started before a change of this listing may predate it: the cached copy, which holds the change, wins. */
  const current = (mark: number, c: MarketCardWire): MarketCardWire =>
    ctx.touchedSince(`listing:${c.postId}`, mark) ? { ...c, listing: copyOf(c.postId) ?? c.listing } : c

  const saveSteps = (postId: string, on: boolean): Steps<SaveResult, boolean> => ({
    read: (l) => l.viewerSaved,
    apply: (l) => (l.viewerSaved === on ? l : { ...l, viewerSaved: on, saveCount: Math.max(0, l.saveCount + (on ? 1 : -1)) }),
    restore: (saved) => (l) => (l.viewerSaved === saved ? l : { ...l, viewerSaved: saved, saveCount: Math.max(0, l.saveCount + (saved ? 1 : -1)) }),
    send: () => ctx.call(on ? 'PUT' : 'DELETE', MARKET_ROUTES.listingSave(postId), wire.saveResult),
    confirm: (answer) => answer.saved,
    settle: (answer) => (l) => ({ ...l, viewerSaved: answer.saved, saveCount: answer.saveCount }),
  })

  const rateSteps = (postId: string, to: Rating | undefined, input?: { stars: Stars; review?: string }): Steps<RatingResult, Rating | undefined> => ({
    read: (l) => l.viewerRating,
    apply: (l) => withRating(l, to),
    restore: (rating) => (l) => withRating(l, rating),
    send: () =>
      to
        ? ctx.call('PUT', MARKET_ROUTES.listingRating(postId), wire.ratingResult, input)
        : ctx.call('DELETE', MARKET_ROUTES.listingRating(postId), wire.ratingResult),
    confirm: () => to,
    // The totals are the server's; the person's own rating is what was sent.
    settle: (answer) => (l) => ({ ...withRating(l, to), ratingCount: answer.ratingCount, ratingSum: answer.ratingSum }),
  })

  return {
    async search(q, cursor) {
      const mark = ctx.mark()
      const page = await ctx.call('GET', MARKET_ROUTES.market({ ...q, cursor }), wire.marketPage)
      return { ...page, items: page.items.map((c) => current(mark, c)) }
    },
    async listing(postId) {
      const mark = ctx.mark()
      const listing = await ctx.call('GET', MARKET_ROUTES.listing(postId), wire.listingWire)
      return ctx.touchedSince(`listing:${postId}`, mark) ? (copyOf(postId) ?? listing) : listing
    },
    async putListing(postId, input) {
      const epoch = ctx.session.epoch()
      let listing: ListingWire
      try {
        listing = await ctx.call('PUT', MARKET_ROUTES.postListing(postId), wire.listingWire, input)
      } catch (error) {
        // The post was edited while GitHub was asked (the repo changed): this copy of the post is out of date.
        if (epoch === ctx.session.epoch() && error instanceof DataError && error.reason === 'post_changed') ctx.invalidate(keys.post(postId))
        throw error
      }
      if (epoch === ctx.session.epoch()) {
        queryClient.setQueryData(keys.listing(postId), listing)
        const summary = { title: listing.title, category: listing.category, tags: listing.tags, listed: listing.listed }
        patchPost(queryClient, postId, (post) => ({ ...post, listing: summary }))
        ctx.invalidate(keys.marketLists, keys.marketPopular)
      }
      return listing
    },
    async unlist(postId) {
      const epoch = ctx.session.epoch()
      await ctx.call('DELETE', MARKET_ROUTES.postListing(postId), wire.nothing)
      if (epoch !== ctx.session.epoch()) return
      queryClient.setQueryData<ListingWire>(keys.listing(postId), (listing) => listing && { ...listing, listed: false })
      patchPost(queryClient, postId, (post) => (post.listing ? { ...post, listing: { ...post.listing, listed: false } } : post))
      ctx.invalidate(keys.marketLists, keys.marketPopular)
    },
    setSaved: (postId, on) => change(postId, 'save', saveSteps(postId, on)),
    async rate(postId, input) {
      const to: Rating = { stars: input.stars, ...(input.review ? { review: input.review } : {}) }
      const result = await change(postId, 'rate', rateSteps(postId, to, input))
      ctx.invalidate(keys.listingRatings(postId))
      return result
    },
    async unrate(postId) {
      const result = await change(postId, 'rate', rateSteps(postId, undefined))
      ctx.invalidate(keys.listingRatings(postId))
      return result
    },
    ratings: (postId, cursor) => ctx.call('GET', MARKET_ROUTES.listingRatings(postId, cursor), wire.ratingsPage),
    async removeRating(postId, userId) {
      await ctx.call('DELETE', MARKET_ROUTES.listingRatingOf(postId, userId), wire.nothing)
      ctx.invalidate(keys.listing(postId), keys.listingRatings(postId))
      staleLists()
    },
    async recordUse(postId, via) {
      const epoch = ctx.session.epoch()
      try {
        await ctx.call('POST', MARKET_ROUTES.listingUse(postId), wire.nothing, { via })
      } finally {
        // The used count may have moved (it is never pushed to the person who caused it): an open listing reads it again,
        // the lists at their next view. Settled either way: a refused use changes nothing, and one read is cheap.
        if (epoch === ctx.session.epoch()) {
          ctx.invalidate(keys.listing(postId))
          staleLists()
        }
      }
    },
    tags: (prefix) => ctx.call('GET', MARKET_ROUTES.marketTags(prefix), wire.tagSuggestions),
    async popular() {
      const mark = ctx.mark()
      return (await ctx.call('GET', MARKET_ROUTES.marketPopular(), wire.marketCards)).map((c) => current(mark, c))
    },
  }
}
