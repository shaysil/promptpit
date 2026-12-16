// Listing writes (PLAN MK.5, MK-spec §2): list a post, edit the listing, take it off the market. A listing is a 1:1 row on
// the post; only the post's author writes it (not even an admin). The helpers at the top are shared with `posts.ts`, which
// writes the listing of a new post in the post's own transaction and keeps `search_text` and `is_template` in step on an
// edit. Server-only; takes an injected Db.
import { and, eq, gt, inArray, isNull, lt, sql } from 'drizzle-orm'
import { DataError } from '../../../shared/domain/errors.ts'
import { newId } from '../../../shared/domain/ids.ts'
import { listingInputSchema } from '../../../shared/domain/schemas.ts'
import type { ListingInput, ListingSummary, Post, RepoRef } from '../../../shared/domain/types.ts'
import type { ListingWire } from '../../../shared/market-api.ts'
import { isListable, marketSearchText, RATE_MARKET, templateRepoOf } from '../../../shared/rules/market.ts'
import { searchKey } from '../../../shared/rules/mentions.ts'
import type { SessionUser } from '../../_auth/session.ts'
import type { Db, DbOrTx, Tx } from '../../_db/client.ts'
import { toListing, toListingSummary, toPost } from '../../_db/mappers.ts'
import { listings, marketActions, posts, type ListingRow, type PostRow } from '../../_db/schema.ts'
import type { GitHubClient } from '../../_lib/github.ts'
import { Outbox } from '../../_realtime/publisher.ts'
import type { RouteDeps } from '../routes/deps.ts'
import { flushOutbox } from './events.ts'
import { lockPerson } from './locks.ts'

/** The GitHub client the template check reads, as a thunk (built on first use, like the blob store). Absent: no check is possible. */
export type TemplateSource = () => Pick<GitHubClient, 'getRepo'> | undefined

export interface ListingsOpts {
  now?: () => Date
  github?: TemplateSource
  /** The live hub: a put and a removal publish `listing.changed` after the commit (MK.6). */
  hub?: RouteDeps['hub']
}

const DAY_MS = 86_400_000

export const sameRepoRef = (a: RepoRef | null | undefined, b: RepoRef | null | undefined): boolean =>
  a === b || (!!a && !!b && a.owner.toLowerCase() === b.owner.toLowerCase() && a.name.toLowerCase() === b.name.toLowerCase())

/**
 * Whether `repo` is a GitHub template repository, asked before the transaction (never inside it). No repo is no template.
 * When GitHub cannot answer (rate limit, outage, repo gone, no client) the stored flag `prev` stands, and `false` when there
 * is none (MK controller ruling 13).
 */
export async function checkTemplate(github: TemplateSource | undefined, repo: RepoRef | null, prev: boolean | undefined): Promise<boolean> {
  if (!repo) return false
  try {
    const client = github?.()
    if (!client) return prev ?? false
    return (await client.getRepo(repo.owner, repo.name)).is_template
  } catch {
    return prev ?? false
  }
}

/** Refuses the `templates` category unless the repo is a template (`template_only`). */
export function requireTemplateCategory(input: Pick<ListingInput, 'category'>, isTemplate: boolean): void {
  if (input.category === 'templates' && !isTemplate) {
    throw new DataError('invalid', 'The Templates category is only for template repositories', 'template_only')
  }
}

/** The text a listing is searched in, from its fields and the post it is (caption, prompt or code). */
export function searchTextOf(fields: { title: string; tags: readonly string[]; notes?: string | null | undefined }, post: Pick<PostRow, 'caption' | 'body'>): string {
  const body = post.body as { prompt?: string; code?: string }
  return marketSearchText({
    title: fields.title,
    tags: fields.tags,
    ...(fields.notes ? { notes: fields.notes } : {}),
    ...(post.caption ? { caption: post.caption } : {}),
    ...(body.prompt ? { prompt: body.prompt } : {}),
    ...(body.code ? { code: body.code } : {}),
  })
}

const listingRateError = () =>
  new DataError('rate_limited', 'You are listing too fast. Try again in a few minutes.', 'listing_rate')

/**
 * A read-only look at the limit, before the GitHub call: refuses early when the person is already at 10 listing writes in
 * 10 minutes. The exact count and the log insert stay in `takeListingSlot`, inside the transaction.
 */
export async function requireListingSlot(db: DbOrTx, userId: string, at: Date): Promise<void> {
  const { max, windowMin } = RATE_MARKET.listings
  const since = new Date(at.getTime() - windowMin * 60_000)
  const [recent] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(marketActions)
    .where(and(eq(marketActions.userId, userId), eq(marketActions.kind, 'listing'), gt(marketActions.createdAt, since)))
  if ((recent?.n ?? 0) >= max) throw listingRateError()
}

/**
 * Counts one listing write of `userId` against the limit (10 in 10 minutes, from the `market_actions` log) and logs it.
 * Call it with the person locked (`lockPerson`) so the count is exact. Log rows older than a day are removed here.
 */
export async function takeListingSlot(tx: Tx, userId: string, at: Date): Promise<void> {
  const { max, windowMin } = RATE_MARKET.listings
  const since = new Date(at.getTime() - windowMin * 60_000)
  const [recent] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(marketActions)
    .where(and(eq(marketActions.userId, userId), eq(marketActions.kind, 'listing'), gt(marketActions.createdAt, since)))
  if ((recent?.n ?? 0) >= max) throw listingRateError()
  await tx.insert(marketActions).values({ id: newId(), userId, kind: 'listing', createdAt: at })
  await tx.delete(marketActions).where(and(eq(marketActions.userId, userId), lt(marketActions.createdAt, new Date(at.getTime() - DAY_MS))))
}

/** The first listing of a post. `post` is locked by the caller. */
export async function insertListing(tx: Tx, post: PostRow, input: ListingInput, isTemplate: boolean, at: Date): Promise<ListingRow> {
  const [row] = await tx
    .insert(listings)
    .values({
      postId: post.id,
      title: input.title,
      titleKey: searchKey(input.title),
      category: input.category,
      tags: input.tags,
      notes: input.notes ?? null,
      isTemplate,
      searchText: searchTextOf(input, post),
      listedAt: at,
      updatedAt: at,
    })
    .returning()
  if (!row) throw new DataError('server', 'Insert failed')
  return row
}

/**
 * What each of `posts` shows of its listing, for `viewerId`: the listing of a post that is in the market, and the author's
 * own listing even while it is off the market. One query. Posts with nothing to show are absent.
 */
export async function listingSummaries(db: DbOrTx, posts: readonly Pick<Post, 'id' | 'authorId'>[], viewerId?: string): Promise<Record<string, ListingSummary>> {
  if (posts.length === 0) return {}
  const rows = await db
    .select({ postId: listings.postId, title: listings.title, category: listings.category, tags: listings.tags, unlistedAt: listings.unlistedAt })
    .from(listings)
    .where(inArray(listings.postId, posts.map((p) => p.id)))
  const authorOf = new Map(posts.map((p) => [p.id, p.authorId]))
  const out: Record<string, ListingSummary> = {}
  for (const r of rows) {
    if (r.unlistedAt === null || authorOf.get(r.postId) === viewerId) out[r.postId] = toListingSummary(r)
  }
  return out
}

/** `post` with its listing summary when `summaries` has one. */
export function withListing<P extends Post>(post: P, summaries: Record<string, ListingSummary>): P {
  const listing = summaries[post.id]
  return listing ? { ...post, listing } : post
}

/** The listing as its author reads it (the author never has a save or a rating of their own listing). */
export function toAuthorListingWire(row: ListingRow): ListingWire {
  return { ...toListing(row), listed: row.unlistedAt === null, viewerSaved: false }
}

export function createListingsServer(db: Db, opts: ListingsOpts = {}) {
  const now = () => opts.now?.() ?? new Date()

  async function authoredPost(tx: DbOrTx, me: SessionUser, postId: string, lock: boolean): Promise<PostRow> {
    const [row] = lock
      ? await tx.select().from(posts).where(eq(posts.id, postId)).for('no key update')
      : await tx.select().from(posts).where(eq(posts.id, postId))
    if (!row) throw new DataError('not_found', 'Post not found')
    if (row.authorId !== me.userId) throw new DataError('forbidden', 'Only the author can list a post')
    return row
  }

  return {
    /**
     * Lists the author's post, or edits its listing, or lists it again after a removal (the first `listed_at` stays and the
     * counters stay). Only the author, and only a prompt, a code post or a link post with a GitHub repo (`not_listable`).
     * The repo's `is_template` flag is read from GitHub first (outside the transaction); `templates` needs it (`template_only`).
     * At most 10 listing writes in 10 minutes per person.
     */
    async put(me: SessionUser, postId: string, input: unknown): Promise<ListingWire> {
      const parsed = listingInputSchema.safeParse(input)
      if (!parsed.success) throw new DataError('invalid', parsed.error.issues[0]?.message ?? 'Invalid listing')
      const fields = parsed.data
      const at = now()

      // Before the transaction: the checks that need no lock, and the one GitHub call.
      const first = await authoredPost(db, me, postId, false)
      const shape = toPost(first)
      if (!isListable(shape)) throw new DataError('invalid', 'This post cannot be listed', 'not_listable')
      const repo = templateRepoOf(shape)
      // The stored flag is for the post's current repo: `posts.update` resets it to false when the repo changes.
      const [prev] = await db.select({ isTemplate: listings.isTemplate }).from(listings).where(eq(listings.postId, postId))
      await requireListingSlot(db, me.userId, at) // before the GitHub call; the exact take is in the transaction
      const isTemplate = await checkTemplate(opts.github, repo, prev?.isTemplate)
      requireTemplateCategory(fields, isTemplate)

      const outbox = new Outbox()
      const wire = await db.transaction(async (tx) => {
        await lockPerson(tx, me.userId)
        const row = await authoredPost(tx, me, postId, true)
        const locked = toPost(row)
        if (!isListable(locked)) throw new DataError('invalid', 'This post cannot be listed', 'not_listable')
        // The post was edited to another repository while GitHub was asked: the answer is not about this one.
        if (!sameRepoRef(templateRepoOf(locked), repo)) throw new DataError('conflict', 'The post changed. Try again.', 'post_changed')
        await takeListingSlot(tx, me.userId, at)
        const [existing] = await tx.select().from(listings).where(eq(listings.postId, postId))
        outbox.add({ t: 'listing.changed', postId, actorId: me.userId })
        if (!existing) return toAuthorListingWire(await insertListing(tx, row, fields, isTemplate, at))
        const [updated] = await tx
          .update(listings)
          .set({
            title: fields.title,
            titleKey: searchKey(fields.title),
            category: fields.category,
            tags: fields.tags,
            notes: fields.notes ?? null,
            isTemplate,
            searchText: searchTextOf(fields, row),
            unlistedAt: null, // listing again; `listed_at` is the first listing time and stays
            updatedAt: at,
          })
          .where(eq(listings.postId, postId))
          .returning()
        return toAuthorListingWire(updated!)
      })
      await flushOutbox(db, opts, outbox)
      return wire
    },

    /**
     * Takes the author's post off the market. The row, its saves, ratings, reviews and used count stay. Idempotent: true when a
     * listed listing was removed now, false when there was none or it was already off (nothing changed, so nothing to announce).
     */
    async unlist(me: SessionUser, postId: string): Promise<boolean> {
      const at = now()
      const outbox = new Outbox()
      const removed = await db.transaction(async (tx) => {
        await authoredPost(tx, me, postId, true)
        const changed = await tx
          .update(listings)
          .set({ unlistedAt: at, updatedAt: at })
          .where(and(eq(listings.postId, postId), isNull(listings.unlistedAt)))
          .returning({ id: listings.postId })
        if (changed.length > 0) outbox.add({ t: 'listing.changed', postId, actorId: me.userId })
        return changed.length > 0
      })
      await flushOutbox(db, opts, outbox)
      return removed
    },
  }
}
export type ListingsServer = ReturnType<typeof createListingsServer>
