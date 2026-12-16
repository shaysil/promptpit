// The market's reads on the server (PLAN MK.7, MK-spec §5 and §6): the listing search with its tabs, filters and sorts, the tag
// suggestions and "Popular in the market". A listing is its post, so a card is the listing row plus the post, its author and the
// viewer's own save and rating. Server-only; takes an injected Db.
//
// Matching (MK.1): `ILIKE` over `title_key` and `search_text` (both lower case, niqqud folded in JS by `searchKey`) is always the
// matcher; with `MARKET.fuzzy` a title also matches by `word_similarity(q, title_key) >= 0.4` (pg_trgm). The search term is
// `escapeLike`d, so `%`, `_` and `\` are literal. Relevance (no explicit sort): literal title = 0, tag contains = 1, a title only close by
// `word_similarity` = 2, anything else in `search_text` = 3, then `listed_at desc, post_id desc`. Pages are 10 through an opaque offset cursor (the client dedupes by post).
import { and, desc, eq, isNotNull, isNull, type SQL, sql } from 'drizzle-orm'
import { DataError } from '../../../shared/domain/errors.ts'
import type { RepoRef } from '../../../shared/domain/types.ts'
import type { MarketCardWire, MarketPageWire, MarketQuery, MarketSort, TagSuggestion } from '../../../shared/market-api.ts'
import { escapeLike, MARKET, previewOf } from '../../../shared/rules/market.ts'
import { searchKey } from '../../../shared/rules/mentions.ts'
import type { SessionUser } from '../../_auth/session.ts'
import type { Db } from '../../_db/client.ts'
import { toListing, toUser } from '../../_db/mappers.ts'
import { listingRatings, listingSaves, listings, posts, profiles, user } from '../../_db/schema.ts'

/** `word_similarity` needs a few letters to say anything: a one- or two-letter term is matched as text only. */
const FUZZY_MIN_LENGTH = 3
const FUZZY_THRESHOLD = 0.4
const MAX_OFFSET = 100_000

export const encodeCursor = (offset: number): string => Buffer.from(`o:${offset}`).toString('base64url')

/** The offset of a cursor `encodeCursor` made. Anything else is `invalid` (400), never a 500. */
export function decodeCursor(cursor: string): number {
  const match = /^o:(0|[1-9]\d{0,5})$/.exec(Buffer.from(cursor, 'base64url').toString('utf8'))
  const offset = match ? Number(match[1]) : Number.NaN
  if (!(offset <= MAX_OFFSET)) throw new DataError('invalid', 'Invalid cursor')
  return offset
}

/** Escapes a term for `ILIKE ... ESCAPE '\'`: the key is lower case and without niqqud, and `%`, `_`, `\` are literal. */
const containsPattern = (key: string) => `%${escapeLike(key)}%`

/** Columns of a card. The viewer's save and rating come from left joins on the pair key, so each is at most one row. */
function cardsFrom(db: Db, me: SessionUser) {
  return db
    .select({
      listing: listings,
      type: posts.type,
      body: posts.body,
      user,
      profile: profiles,
      savedBy: listingSaves.userId,
      stars: listingRatings.stars,
      review: listingRatings.review,
    })
    .from(listings)
    .innerJoin(posts, eq(posts.id, listings.postId))
    .innerJoin(user, eq(user.id, posts.authorId))
    .innerJoin(profiles, eq(profiles.userId, posts.authorId))
    .leftJoin(listingSaves, and(eq(listingSaves.postId, listings.postId), eq(listingSaves.userId, me.userId)))
    .leftJoin(listingRatings, and(eq(listingRatings.postId, listings.postId), eq(listingRatings.userId, me.userId)))
}

type CardRow = Awaited<ReturnType<ReturnType<typeof cardsFrom>['limit']>>[number]

function toCard(row: CardRow): MarketCardWire {
  const body = row.body as { prompt?: string; code?: string; repo?: RepoRef }
  const text = row.type === 'code' ? body.code : row.type === 'prompt' ? body.prompt : undefined
  const preview = text === undefined ? '' : previewOf(text)
  return {
    postId: row.listing.postId,
    type: row.type as MarketCardWire['type'],
    listing: {
      ...toListing(row.listing),
      listed: row.listing.unlistedAt === null,
      viewerSaved: row.savedBy !== null,
      ...(row.stars !== null ? { viewerRating: { stars: row.stars as 1, ...(row.review ? { review: row.review } : {}) } } : {}),
    },
    author: toUser(row.user, row.profile),
    ...(preview ? { preview } : {}),
    ...(body.repo ? { repo: body.repo } : {}),
  }
}

const ORDER: Record<MarketSort, (SQL | ReturnType<typeof desc>)[]> = {
  newest: [],
  saved: [desc(listings.saveCount)],
  used: [desc(listings.usedCount)],
  rated: [desc(listings.bayesScore)],
}

/**
 * The query behind `search`, one row over the page size so the next page is known. Exported for the plan test (`EXPLAIN`).
 * Without `q` and `sort` it is newest first; with `q` and no `sort`, by relevance; an explicit `sort` always wins.
 */
export function marketSearchQuery(db: Db, me: SessionUser, query: MarketQuery, offset = 0) {
  const key = query.q === undefined ? '' : searchKey(query.q)
  const pattern = containsPattern(key)
  const conditions: (SQL | undefined)[] = []

  // Tabs: `all` and `saved` show listed ones only; `mine` is the viewer's own, unlisted included.
  if (query.tab === 'mine') conditions.push(eq(posts.authorId, me.userId))
  else conditions.push(isNull(listings.unlistedAt))
  if (query.tab === 'saved') conditions.push(isNotNull(listingSaves.userId))
  if (query.category) conditions.push(eq(listings.category, query.category))
  if (query.tag) conditions.push(sql`${listings.tags} @> array[${query.tag}]::text[]`)

  let relevance: SQL | undefined
  if (key !== '') {
    const literal = sql`${listings.titleKey} ilike ${pattern} escape '\\'`
    // A tag has no spaces: "next js" looks for the tag `next-js`.
    const tagPattern = containsPattern(key.replace(/\s+/g, '-'))
    const inTags = sql`exists (select 1 from unnest(${listings.tags}) as tag(name) where tag.name ilike ${tagPattern} escape '\\')`
    const inText = sql`${listings.searchText} ilike ${pattern} escape '\\'` // holds the title and the tags too
    if (MARKET.fuzzy && Array.from(key).length >= FUZZY_MIN_LENGTH) {
      const close = sql`word_similarity(${key}, ${listings.titleKey}) >= ${FUZZY_THRESHOLD}`
      conditions.push(sql`(${literal} or ${close} or ${inTags} or ${inText})`)
      relevance = sql`case when ${literal} then 0 when ${inTags} then 1 when ${close} then 2 else 3 end`
    } else {
      conditions.push(sql`(${inTags} or ${inText})`)
      relevance = sql`case when ${literal} then 0 when ${inTags} then 1 else 3 end`
    }
  }

  const order: (SQL | ReturnType<typeof desc>)[] = query.sort ? ORDER[query.sort] : relevance ? [relevance] : []
  return cardsFrom(db, me)
    .where(and(...conditions))
    .orderBy(...order, desc(listings.listedAt), desc(listings.postId))
    .limit(MARKET.pageSize + 1)
    .offset(offset)
}

export function createMarketServer(db: Db, opts: { now?: () => Date } = {}) {
  const now = () => opts.now?.() ?? new Date()

  return {
    /** `GET market`: one page of cards. The cursor is the offset of the page (a cursor it did not make is `invalid`). */
    async search(me: SessionUser, query: MarketQuery): Promise<MarketPageWire> {
      const offset = query.cursor === undefined ? 0 : decodeCursor(query.cursor)
      const rows = await marketSearchQuery(db, me, query, offset)
      const more = rows.length > MARKET.pageSize
      return { items: rows.slice(0, MARKET.pageSize).map(toCard), nextCursor: more ? encodeCursor(offset + MARKET.pageSize) : null }
    },

    /** `GET market/tags?prefix`: tags of listed listings starting with the prefix, most used first, then by name; at most 8. */
    async tags(prefix: string): Promise<TagSuggestion[]> {
      const start = searchKey(prefix.trim()).replace(/\s+/g, '-') // "next j" is looking for "next-js"
      const pattern = `${escapeLike(start)}%`
      const { rows } = await db.execute<{ tag: string; count: number }>(sql`
        select tag.name as tag, count(*)::int as count
        from ${listings} cross join lateral unnest(${listings.tags}) as tag(name)
        where ${listings.unlistedAt} is null and tag.name like ${pattern} escape '\\'
        group by tag.name
        order by count desc, tag.name
        limit ${MARKET.tagSuggestMax}`)
      return rows.map((r) => ({ tag: r.tag, count: r.count }))
    },

    /**
     * `GET market/popular`: up to 3 listed listings with the most saves made in the last 30 days (a save made exactly 30 days
     * ago counts), ties to the newest listing. A place no recent save fills goes to the newest listing without one. No listings,
     * no cards.
     */
    async popular(me: SessionUser): Promise<MarketCardWire[]> {
      const since = new Date(now().getTime() - MARKET.popularDays * 24 * 60 * 60 * 1000)
      const recent = sql<number>`(select count(*) from ${listingSaves} where ${listingSaves.postId} = ${listings.postId} and ${listingSaves.createdAt} >= ${since})`
      const rows = await cardsFrom(db, me)
        .where(isNull(listings.unlistedAt))
        .orderBy(desc(recent), desc(listings.listedAt), desc(listings.postId))
        .limit(MARKET.popularMax)
      return rows.map(toCard)
    },
  }
}
