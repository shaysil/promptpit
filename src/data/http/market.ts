// The code market over HTTP (PLAN MK.8, MK-spec "Client"). Save, rate and unrate show their change in every cached copy of the
// listing before the server answers (its own query, the market lists, Popular) and take it back when the server refuses.
import type { InfiniteData } from '@tanstack/react-query'
import { DataError } from '@shared/domain/errors.ts'
import type { Stars } from '@shared/domain/types.ts'
import { MARKET_ROUTES, type ListingWire, type MarketCardWire, type MarketPageWire } from '@shared/market-api.ts'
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

  // One request at a time for each listing and kind of change, so the server sees the taps in order. The last tap decides
  // what is shown; an earlier one that fails changes nothing.
  const chains = new Map<string, Promise<unknown>>()
  const latest = new Map<string, number>()
  let sequence = 0
  function serial<T>(key: string, run: () => Promise<T>): Promise<T> {
    const result = (chains.get(key) ?? Promise.resolve()).then(run, run)
    const tail = result.catch(() => undefined)
    chains.set(key, tail)
    void tail.then(() => chains.get(key) === tail && chains.delete(key))
    return result
  }

  /**
   * Shows `apply` now, sends the change, then shows the server's answer (`settle`), unless a later tap has taken over. A
   * refusal shows `undo` (again unless a later tap has taken over). A session that ended meanwhile gets no writes.
   */
  async function change<T>(
    postId: string,
    kind: 'save' | 'rate',
    steps: { apply: Patch; undo: Patch; send: () => Promise<T>; settle: (answer: T) => Patch },
  ): Promise<T> {
    const epoch = ctx.session.epoch()
    const over = () => epoch !== ctx.session.epoch()
    const key = `${kind}:${postId}`
    const token = ++sequence
    latest.set(key, token)
    const mine = () => !over() && latest.get(key) === token
    await stopReads(postId)
    if (!over()) patchListing(postId, steps.apply)
    try {
      const answer = await serial(key, steps.send)
      if (!over()) {
        if (mine()) patchListing(postId, steps.settle(answer))
        staleLists()
      }
      return answer
    } catch (error) {
      if (mine()) patchListing(postId, steps.undo)
      // The listing is gone or not the person's to touch: this copy is out of date.
      if (!over() && error instanceof DataError && (error.code === 'not_found' || error.code === 'forbidden')) {
        void queryClient.invalidateQueries({ queryKey: keys.listing(postId) })
        staleLists()
      }
      throw error
    } finally {
      if (latest.get(key) === token) latest.delete(key)
    }
  }

  const rated = (postId: string, to: Rating | undefined) => {
    const prior = copyOf(postId)?.viewerRating
    return { apply: (l: ListingWire) => withRating(l, to), undo: (l: ListingWire) => withRating(l, prior) }
  }

  return {
    search: (q, cursor) => ctx.call('GET', MARKET_ROUTES.market({ ...q, cursor }), wire.marketPage),
    listing: (postId) => ctx.call('GET', MARKET_ROUTES.listing(postId), wire.listingWire),
    async putListing(postId, input) {
      const epoch = ctx.session.epoch()
      const listing = await ctx.call('PUT', MARKET_ROUTES.postListing(postId), wire.listingWire, input)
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
    setSaved: (postId, on) =>
      change(postId, 'save', {
        apply: (l) => (l.viewerSaved === on ? l : { ...l, viewerSaved: on, saveCount: Math.max(0, l.saveCount + (on ? 1 : -1)) }),
        undo: (l) => (l.viewerSaved === on ? { ...l, viewerSaved: !on, saveCount: Math.max(0, l.saveCount + (on ? -1 : 1)) } : l),
        send: () => ctx.call(on ? 'PUT' : 'DELETE', MARKET_ROUTES.listingSave(postId), wire.saveResult),
        settle: (answer) => (l) => ({ ...l, viewerSaved: answer.saved, saveCount: answer.saveCount }),
      }),
    async rate(postId, input) {
      const to: Rating = { stars: input.stars, ...(input.review ? { review: input.review } : {}) }
      const result = await change(postId, 'rate', {
        ...rated(postId, to),
        send: () => ctx.call('PUT', MARKET_ROUTES.listingRating(postId), wire.ratingResult, input),
        settle: (answer) => (l) => ({ ...l, ratingCount: answer.ratingCount, ratingSum: answer.ratingSum }),
      })
      ctx.invalidate(keys.listingRatings(postId))
      return result
    },
    async unrate(postId) {
      const result = await change(postId, 'rate', {
        ...rated(postId, undefined),
        send: () => ctx.call('DELETE', MARKET_ROUTES.listingRating(postId), wire.ratingResult),
        settle: (answer) => (l) => ({ ...l, ratingCount: answer.ratingCount, ratingSum: answer.ratingSum }),
      })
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
      await ctx.call('POST', MARKET_ROUTES.listingUse(postId), wire.nothing, { via })
      if (epoch !== ctx.session.epoch()) return
      // The used count may have moved: an open listing reads it again, the rest at their next view.
      ctx.invalidate(keys.listing(postId))
      staleLists()
    },
    tags: (prefix) => ctx.call('GET', MARKET_ROUTES.marketTags(prefix), wire.tagSuggestions),
    popular: () => ctx.call('GET', MARKET_ROUTES.marketPopular(), wire.marketCards),
  }
}
