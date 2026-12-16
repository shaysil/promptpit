// Wire contract of the code market (MK-spec "Routes", PLAN MK.3). Shared by api/ (which serves it) and src/data
// (which calls it). The pure rules (tags, rating display, search text) are in shared/rules/market.ts.
import { z } from 'zod'
import { LIMITS } from './domain/limits.ts'
import { CONTROL_CHARS, listingInputSchema, maxChars, ratingInputSchema } from './domain/schemas.ts'
import type { Listing, ListingCategory, ListingUseVia, RepoRef, Stars, User } from './domain/types.ts'
import { LISTING_CATEGORIES, MARKET, normalizeTag } from './rules/market.ts'

export { listingInputSchema, ratingInputSchema }

/** `POST listings/:id/use`: how the person used the listing. The server records the first use of each person only. */
export const useInputSchema = z.strictObject({ via: z.enum(['copy', 'github', 'template']) satisfies z.ZodType<ListingUseVia> })
export type UseInput = z.infer<typeof useInputSchema>

export const MARKET_SORTS = ['newest', 'saved', 'used', 'rated'] as const
export const MARKET_TABS = ['all', 'saved', 'mine'] as const
export type MarketSort = (typeof MARKET_SORTS)[number]
export type MarketTab = (typeof MARKET_TABS)[number]

/** An empty (or blank) query value is the same as an absent one: `?category=&tag=` is no filter. */
const absentWhenBlank = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? undefined : v), schema.optional())

export interface MarketQuery {
  q?: string
  category?: ListingCategory
  tag?: string
  sort?: MarketSort
  tab: MarketTab
  cursor?: string
}

/**
 * `GET market` query. `q` is trimmed and a blank one is no search; at most `MARKET.qMax` code points. `tag` is normalised
 * (`React` is `react`) and refused when it is not a tag. `sort` is absent unless chosen: with `q` the server ranks by
 * relevance, else newest first. `tab` is `all` unless sent.
 */
export const marketQuerySchema = z
  .strictObject({
    q: z
      .string()
      .trim()
      .refine((v) => !CONTROL_CHARS.test(v), { message: 'invalid_q' }) // U+0000 would be a Postgres error (22021), not a 400
      .superRefine(maxChars(MARKET.qMax))
      .optional(),
    category: absentWhenBlank(z.enum(LISTING_CATEGORIES)),
    tag: absentWhenBlank(
      z.string().transform((v, ctx) => {
        const tag = normalizeTag(v)
        if (tag === null) ctx.issues.push({ code: 'custom', message: 'invalid_tag', input: v })
        return tag ?? ''
      }),
    ),
    sort: z.enum(MARKET_SORTS).optional(),
    tab: z.enum(MARKET_TABS).default('all'),
    cursor: z.string().min(1).max(LIMITS.cursorMax).optional(),
  })
  .transform(({ q, ...rest }): MarketQuery => (q ? { ...rest, q } : rest))

/** A listing as a reader gets it: the row, whether it is in the market now, and the reader's own save and rating. */
export type ListingWire = Listing & {
  /** False while it is unlisted (only the author sees it, in My listings). */
  listed: boolean
  viewerSaved: boolean
  viewerRating?: { stars: Stars; review?: string }
}

/** One card of the market: the listing and what is needed to draw the post it is. */
export interface MarketCardWire {
  postId: string
  type: 'prompt' | 'code' | 'link'
  listing: ListingWire
  author: User
  /** The first lines of the prompt or code (`previewOf`). */
  preview?: string
  repo?: RepoRef
}

/** `GET market`. */
export interface MarketPageWire {
  items: MarketCardWire[]
  nextCursor: string | null
}

/** One rating with its review, and who gave it. */
export interface RatingWire {
  postId: string
  user: User
  stars: Stars
  review?: string
  createdAt: string
  editedAt?: string
}

/** `GET listings/:id/ratings`. */
export interface RatingsPageWire {
  items: RatingWire[]
  nextCursor: string | null
}

/** `PUT` and `DELETE listings/:id/save`. */
export interface SaveResult {
  saved: boolean
  saveCount: number
}

/** `PUT` and `DELETE listings/:id/rating`: the listing's totals, so the client shows the new average at once. */
export interface RatingResult {
  ratingCount: number
  ratingSum: number
}

/** `GET market/tags?prefix=`. */
export interface TagSuggestion {
  tag: string
  count: number
}

function query(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) if (value !== undefined) search.set(key, String(value))
  const text = search.toString()
  return text ? `?${text}` : ''
}
const id = encodeURIComponent

/** Path builders for the market routes (all under /api/data). */
export const MARKET_ROUTES = {
  market: (q: Partial<MarketQuery> = {}) =>
    `/api/data/market${query({ q: q.q, category: q.category, tag: q.tag, sort: q.sort, tab: q.tab, cursor: q.cursor })}`,
  marketTags: (prefix?: string) => `/api/data/market/tags${query({ prefix: prefix || undefined })}`,
  marketPopular: () => '/api/data/market/popular',
  postListing: (postId: string) => `/api/data/posts/${id(postId)}/listing`,
  listing: (postId: string) => `/api/data/listings/${id(postId)}`,
  listingSave: (postId: string) => `/api/data/listings/${id(postId)}/save`,
  listingRating: (postId: string) => `/api/data/listings/${id(postId)}/rating`,
  listingRatings: (postId: string, cursor?: string) => `/api/data/listings/${id(postId)}/ratings${query({ cursor })}`,
  listingRatingOf: (postId: string, userId: string) => `/api/data/listings/${id(postId)}/ratings/${id(userId)}`,
  listingUse: (postId: string) => `/api/data/listings/${id(postId)}/use`,
} as const
