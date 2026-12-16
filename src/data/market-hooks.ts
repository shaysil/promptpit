// The market hooks (PLAN MK.8). Only the lazy market screens import this file, directly (never through the `@/data` barrel), so the
// feed entry does not carry them (SPEC §10.2). `useRecordUse`, the one the feed card needs, stays in ./hooks.ts.
import { useInfiniteQuery, type QueryKey } from '@tanstack/react-query'
import { useCallback, useMemo } from 'react'
import type { ListingInput, Stars } from '@shared/domain/types.ts'
import type { ListingWire, MarketCardWire, MarketQuery, RatingResult, RatingWire, SaveResult, TagSuggestion } from '@shared/market-api.ts'
import { READ, behindSession, toState, useRead, useSession, type DataState } from './hooks'
import { keys } from './http/keys'
import { useOnline } from './online'
import { useData } from './provider'

export interface CursorPagedState<T> extends DataState<T[]> {
  hasMore: boolean
  loadMore(): void
  loadingMore: boolean
  /** The next page failed; `loadMore` tries it again. */
  loadMoreError: boolean
}

/** Pages with an opaque cursor, each item once (a page can repeat what an earlier one held: offset cursors, MK ruling 16). */
function useCursorPages<T>(
  queryKey: QueryKey,
  read: (cursor: string | undefined) => Promise<{ items: T[]; nextCursor: string | null }>,
  idOf: (item: T) => string,
  opts: { enabled?: boolean } = {},
): CursorPagedState<T> {
  const online = useOnline()
  const session = useSession()
  const me = session.data?.user.id
  const query = useInfiniteQuery({
    ...READ,
    queryKey,
    queryFn: ({ pageParam }) => read(pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: me !== undefined && (opts.enabled ?? true),
  })
  const items = query.data && [...new Map(query.data.pages.flatMap((p) => p.items).map((item) => [idOf(item), item])).values()]
  const state = behindSession(session, toState({ data: items, error: query.error, refetch: query.refetch }, online))
  const ready = state.status === 'ready'
  return {
    ...state,
    hasMore: ready && query.hasNextPage,
    loadingMore: query.isFetchingNextPage,
    loadMoreError: ready && query.isFetchNextPageError && !query.isFetchingNextPage,
    loadMore: () => {
      if (ready && query.hasNextPage && !query.isFetchingNextPage) void query.fetchNextPage()
    },
  }
}

/** The market list for one filter set, 10 a page, each listing once. The caller debounces `q`. A change of the live socket marks it stale; it reads again when shown. */
export function useMarket(q: Partial<MarketQuery>): CursorPagedState<MarketCardWire> {
  const data = useData()
  return useCursorPages(keys.marketList(q), (cursor) => data.market.search(q, cursor), (card) => card.postId)
}

/** One listing with the reader's own save and rating. `not_found` for an unlisted listing that is not the reader's. */
export function useListing(postId: string | undefined): DataState<ListingWire> {
  const data = useData()
  return useRead(keys.listing(postId ?? ''), () => data.market.listing(postId!), { enabled: postId !== undefined, poll: true })
}

/** The reviews of a listing, newest first, 20 a page. */
export function useListingRatings(postId: string): CursorPagedState<RatingWire> {
  const data = useData()
  return useCursorPages(keys.listingRatings(postId), (cursor) => data.market.ratings(postId, cursor), (rating) => rating.user.id)
}

/** "Popular in the market": up to 3 listings, empty when there are none. */
export function usePopularListings(opts: { enabled?: boolean } = {}): DataState<MarketCardWire[]> {
  const data = useData()
  return useRead(keys.marketPopular, () => data.market.popular(), { enabled: opts.enabled, poll: true })
}

/** Tags that start with `prefix` (at most 8); nothing is asked for a blank one. The caller debounces. */
export function useTagSuggestions(prefix: string, opts: { enabled?: boolean } = {}): DataState<TagSuggestion[]> {
  const data = useData()
  return useRead(keys.marketTags(prefix), () => data.market.tags(prefix), { enabled: prefix.trim() !== '' && (opts.enabled ?? true) })
}

/** Saves or unsaves a listing; the change shows at once and is taken back when refused (see `MarketRepo`). */
export function useSaveListing(): (postId: string, on: boolean) => Promise<SaveResult> {
  const data = useData()
  return useCallback((postId, on) => data.market.setSaved(postId, on), [data])
}

/** Rates (1 to 5, with an optional review) or removes the person's rating; the change shows at once and is taken back when refused. */
export function useRateListing(): {
  rate(postId: string, input: { stars: Stars; review?: string }): Promise<RatingResult>
  unrate(postId: string): Promise<RatingResult>
} {
  const data = useData()
  return useMemo(() => ({ rate: (postId, input) => data.market.rate(postId, input), unrate: (postId) => data.market.unrate(postId) }), [data])
}

/** Lists a post (or edits its listing, or lists it again). */
export function usePutListing(): (postId: string, input: ListingInput) => Promise<ListingWire> {
  const data = useData()
  return useCallback((postId, input) => data.market.putListing(postId, input), [data])
}

/** Takes a post out of the market. Saves, ratings and the used count are kept. */
export function useUnlist(): (postId: string) => Promise<void> {
  const data = useData()
  return useCallback((postId) => data.market.unlist(postId), [data])
}

/** Admins only: removes one person's whole rating and review. */
export function useRemoveRating(): (postId: string, userId: string) => Promise<void> {
  const data = useData()
  return useCallback((postId, userId) => data.market.removeRating(postId, userId), [data])
}
