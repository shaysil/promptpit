import { describe, expect, expectTypeOf, it } from 'vitest'
import {
  listingInputSchema,
  MARKET_ROUTES,
  marketQuerySchema,
  ratingInputSchema,
  useInputSchema,
  type ListingWire,
  type MarketCardWire,
  type MarketPageWire,
  type RatingResult,
  type RatingsPageWire,
  type RatingWire,
  type SaveResult,
  type TagSuggestion,
} from './market-api.ts'
import { newId } from './domain/ids.ts'
import type { Listing, ListingInput } from './domain/types.ts'

const x = (n: number) => 'x'.repeat(n)
const emoji = (n: number) => '😀'.repeat(n)
const listing = (over: Record<string, unknown> = {}) => ({ title: 'Debounce hook', category: 'code_snippets', tags: [], ...over })
const okListing = (input: unknown) => listingInputSchema.safeParse(input).success

describe('listingInputSchema', () => {
  it('accepts the minimum and the full form', () => {
    expect(okListing(listing())).toBe(true)
    expect(okListing(listing({ tags: ['react', 'hooks'], notes: 'Use it with **React 19**.' }))).toBe(true)
  })

  it('trims the title; empty and 81 characters are refused, 80 code points pass', () => {
    expect(listingInputSchema.parse(listing({ title: '  Hello  ' })).title).toBe('Hello')
    expect(okListing(listing({ title: '   ' }))).toBe(false)
    expect(okListing(listing({ title: x(80) }))).toBe(true)
    expect(okListing(listing({ title: x(81) }))).toBe(false)
    expect(okListing(listing({ title: emoji(80) }))).toBe(true)
    expect(okListing(listing({ title: emoji(81) }))).toBe(false)
    expect(okListing(listing({ title: undefined }))).toBe(false)
  })

  it('takes one of the eight categories only', () => {
    for (const category of ['prompts', 'prompt_packs', 'agent_skills', 'claude_md', 'code_snippets', 'ui_components', 'templates', 'scripts_tools']) {
      expect(okListing(listing({ category }))).toBe(true)
    }
    expect(okListing(listing({ category: 'other' }))).toBe(false)
    expect(okListing(listing({ category: '' }))).toBe(false)
    expect(okListing(listing({ category: undefined }))).toBe(false)
  })

  it('normalises tags: lower case, niqqud and bidi marks stripped, spaces to a dash', () => {
    expect(listingInputSchema.parse(listing({ tags: ['React', ' Next JS ', 'שָׁלוֹם'] })).tags).toEqual(['react', 'next-js', 'שלום'])
  })

  it('counts tags after normalising and removing duplicates', () => {
    expect(listingInputSchema.parse(listing({ tags: ['React', 'react', 'REACT', ' ', 'a', 'b', 'c', 'd'] })).tags).toEqual(['react', 'a', 'b', 'c', 'd'])
    expect(okListing(listing({ tags: ['a', 'b', 'c', 'd', 'e'] }))).toBe(true)
  })

  it('refuses a 6th distinct tag', () => {
    const r = listingInputSchema.safeParse(listing({ tags: ['a', 'b', 'c', 'd', 'e', 'f'] }))
    expect(r.success).toBe(false)
    expect(r.error?.issues[0]).toMatchObject({ code: 'too_big', path: ['tags'] })
    expect(okListing(listing({ tags: ['a', 'A', 'b', 'c', 'd', 'e', 'f'] }))).toBe(false)
  })

  it('refuses a tag with a character outside Hebrew or Latin letters, digits and an inner dash', () => {
    for (const tag of ['C#', 'node.js', '-x', 'x-', 'a--b', 'a_b', 'emoji😀', x(25)]) {
      const r = listingInputSchema.safeParse(listing({ tags: [tag] }))
      expect(r.success, tag).toBe(false)
      expect(r.error?.issues[0].message, tag).toBe('invalid_tag')
    }
    expect(okListing(listing({ tags: [x(24)] }))).toBe(true)
  })

  it('caps the raw list so a huge array is refused before it is normalised', () => {
    expect(okListing(listing({ tags: Array.from({ length: 51 }, () => 'a') }))).toBe(false)
  })

  it('trims the notes, drops empty ones, caps at 2,000 code points and refuses a mention token', () => {
    expect(listingInputSchema.parse(listing({ notes: '  hi  ' })).notes).toBe('hi')
    expect(listingInputSchema.parse(listing({ notes: '   ' })).notes).toBeUndefined()
    expect(okListing(listing({ notes: emoji(2000) }))).toBe(true)
    expect(okListing(listing({ notes: emoji(2001) }))).toBe(false)
    expect(okListing(listing({ notes: `thanks <@${newId()}>` }))).toBe(false)
    expect(okListing(listing({ notes: 'plain @maya' }))).toBe(true)
  })

  it('refuses unknown keys and a non-object', () => {
    expect(okListing(listing({ isTemplate: true }))).toBe(false)
    expect(okListing(listing({ postId: 'p' }))).toBe(false)
    expect(okListing('x')).toBe(false)
  })

  it('defaults tags to an empty list', () => {
    expect(listingInputSchema.parse({ title: 't', category: 'prompts' }).tags).toEqual([])
  })

  it('its output is a ListingInput', () => {
    const parsed: ListingInput = listingInputSchema.parse(listing())
    expectTypeOf(parsed.category).toEqualTypeOf<ListingInput['category']>()
  })
})

describe('ratingInputSchema', () => {
  const ok = (input: unknown) => ratingInputSchema.safeParse(input).success

  it('takes whole stars from 1 to 5', () => {
    for (const stars of [1, 2, 3, 4, 5]) expect(ok({ stars })).toBe(true)
    for (const stars of [0, 6, 4.5, -1, '3', null, undefined, Number.NaN]) expect(ok({ stars }), String(stars)).toBe(false)
  })

  it('trims the review and drops an empty one', () => {
    expect(ratingInputSchema.parse({ stars: 4, review: '  Great  ' })).toEqual({ stars: 4, review: 'Great' })
    expect(ratingInputSchema.parse({ stars: 4, review: '   ' }).review).toBeUndefined()
    expect(ratingInputSchema.parse({ stars: 4 }).review).toBeUndefined()
  })

  it('caps the review at 1,000 code points and refuses a mention token', () => {
    expect(ok({ stars: 5, review: emoji(1000) })).toBe(true)
    expect(ok({ stars: 5, review: emoji(1001) })).toBe(false)
    expect(ok({ stars: 5, review: `ty <@${newId()}>` })).toBe(false)
  })

  it('refuses unknown keys', () => {
    expect(ok({ stars: 5, userId: 'u' })).toBe(false)
  })
})

describe('useInputSchema', () => {
  it('takes copy, github and template', () => {
    for (const via of ['copy', 'github', 'template']) expect(useInputSchema.safeParse({ via }).success).toBe(true)
    expect(useInputSchema.safeParse({ via: 'fork' }).success).toBe(false)
    expect(useInputSchema.safeParse({}).success).toBe(false)
    expect(useInputSchema.safeParse({ via: 'copy', x: 1 }).success).toBe(false)
  })
})

describe('marketQuerySchema', () => {
  const parse = (input: unknown) => marketQuerySchema.safeParse(input)

  it('defaults the tab to all and leaves the rest absent', () => {
    expect(parse({})).toMatchObject({ success: true, data: { tab: 'all' } })
    expect(parse({}).data).toEqual({ tab: 'all' })
  })

  it('takes every sort, category and tab', () => {
    for (const sort of ['newest', 'saved', 'used', 'rated']) expect(parse({ sort }).success).toBe(true)
    for (const tab of ['all', 'saved', 'mine']) expect(parse({ tab }).success).toBe(true)
    expect(parse({ category: 'templates' }).success).toBe(true)
  })

  it('refuses a bad sort, tab, category and unknown keys', () => {
    expect(parse({ sort: 'popular' }).success).toBe(false)
    expect(parse({ tab: 'other' }).success).toBe(false)
    expect(parse({ category: 'nope' }).success).toBe(false)
    expect(parse({ page: '2' }).success).toBe(false)
  })

  it('trims q; whitespace only is no search; 100 characters pass, 101 are refused', () => {
    expect(parse({ q: '  react  ' }).data?.q).toBe('react')
    expect(parse({ q: '   ' }).data?.q).toBeUndefined()
    expect(parse({ q: '' }).data?.q).toBeUndefined()
    expect(parse({ q: x(100) }).success).toBe(true)
    expect(parse({ q: x(101) }).success).toBe(false)
  })

  it('normalises the tag and refuses one that is not a tag', () => {
    expect(parse({ tag: 'React' }).data?.tag).toBe('react')
    expect(parse({ tag: 'C#' }).success).toBe(false)
    expect(parse({ tag: 'node.js' }).success).toBe(false)
  })

  it('reads an empty category or tag as absent', () => {
    expect(parse({ category: '', tag: '', q: '' }).data).toEqual({ tab: 'all' })
    expect(parse({ category: '  ', tag: '  ' }).data).toEqual({ tab: 'all' })
  })

  it('bounds the cursor', () => {
    expect(parse({ cursor: 'abc' }).success).toBe(true)
    expect(parse({ cursor: '' }).success).toBe(false)
    expect(parse({ cursor: x(301) }).success).toBe(false)
  })
})

describe('MARKET_ROUTES', () => {
  it('builds the paths under /api/data', () => {
    expect(MARKET_ROUTES.market({})).toBe('/api/data/market')
    expect(MARKET_ROUTES.market({ q: 'a b', sort: 'saved', tab: 'mine', category: 'prompts', tag: 'x', cursor: 'c' })).toBe(
      '/api/data/market?q=a+b&category=prompts&tag=x&sort=saved&tab=mine&cursor=c',
    )
    expect(MARKET_ROUTES.marketTags('re')).toBe('/api/data/market/tags?prefix=re')
    expect(MARKET_ROUTES.marketTags('')).toBe('/api/data/market/tags')
    expect(MARKET_ROUTES.marketPopular()).toBe('/api/data/market/popular')
    expect(MARKET_ROUTES.postListing('p 1')).toBe('/api/data/posts/p%201/listing')
    expect(MARKET_ROUTES.listing('p')).toBe('/api/data/listings/p')
    expect(MARKET_ROUTES.listingSave('p')).toBe('/api/data/listings/p/save')
    expect(MARKET_ROUTES.listingRating('p')).toBe('/api/data/listings/p/rating')
    expect(MARKET_ROUTES.listingRatings('p')).toBe('/api/data/listings/p/ratings')
    expect(MARKET_ROUTES.listingRatings('p', 'c/1')).toBe('/api/data/listings/p/ratings?cursor=c%2F1')
    expect(MARKET_ROUTES.listingRatingOf('p', 'u/1')).toBe('/api/data/listings/p/ratings/u%2F1')
    expect(MARKET_ROUTES.listingUse('p')).toBe('/api/data/listings/p/use')
  })
})

describe('wire types', () => {
  it('compose from the domain Listing', () => {
    expectTypeOf<ListingWire>().toMatchTypeOf<Listing>()
    expectTypeOf<ListingWire['listed']>().toEqualTypeOf<boolean>()
    expectTypeOf<ListingWire['viewerSaved']>().toEqualTypeOf<boolean>()
    expectTypeOf<MarketCardWire['type']>().toEqualTypeOf<'prompt' | 'code' | 'link'>()
    expectTypeOf<MarketPageWire['nextCursor']>().toEqualTypeOf<string | null>()
    expectTypeOf<RatingsPageWire['nextCursor']>().toEqualTypeOf<string | null>()
    expectTypeOf<RatingWire['stars']>().toEqualTypeOf<1 | 2 | 3 | 4 | 5>()
    expectTypeOf<SaveResult>().toEqualTypeOf<{ saved: boolean; saveCount: number }>()
    expectTypeOf<RatingResult>().toEqualTypeOf<{ ratingCount: number; ratingSum: number }>()
    expectTypeOf<TagSuggestion>().toEqualTypeOf<{ tag: string; count: number }>()
  })
})
