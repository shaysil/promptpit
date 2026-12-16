// Posts on the server (PLAN M2.8, SPEC §6.3, §6.4, §6.12). Each function takes the acting person from the route's
// `requireMember`, never from input, and checks permission with the shared rules. Server-only; takes an injected Db.
import { and, desc, eq, gt, inArray, isNotNull, lte, max, or, sql, type SQL, getTableColumns } from 'drizzle-orm'
import type { RepoInfo } from '../../../shared/api.ts'
import type { FeedPageWire, PostCounts, PostWire } from '../../../shared/data-api.ts'
import { DataError } from '../../../shared/domain/errors.ts'
import {
  feedQuerySchema,
  linkPreviewSchema,
  newPostInputSchema,
  postPatchSchema,
  repoRefSchema,
} from '../../../shared/domain/schemas.ts'
import type { Comment, FeedQuery, LinkPreview, NewPostInput, Post, PostImage, PostImageView, PostPatch, RepoRef, User } from '../../../shared/domain/types.ts'
import { LIMITS } from '../../../shared/domain/limits.ts'
import { isListable, templateRepoOf } from '../../../shared/rules/market.ts'
import { DEFAULT_REACTION, isReaction, type Reaction } from '../../../shared/rules/reactions.ts'
import { canDeletePost, canEditPost } from '../../../shared/rules/permissions.ts'
import { decodeCursor, encodeCursor } from '../../../shared/rules/feed.ts'
import { repoRefFromUrl } from '../../../shared/rules/github.ts'
import type { SessionUser } from '../../_auth/session.ts'
import type { Db, DbOrTx, Tx } from '../../_db/client.ts'
import { postRow, toComment, toPost, toPostImageView, toUser } from '../../_db/mappers.ts'
import { comments, friendships, likes, listings, media, notifications, postImages, posts, profiles, user, type PostBodyJson, type PostRow } from '../../_db/schema.ts'
import { Outbox } from '../../_realtime/publisher.ts'
import type { BlobStore } from '../../_lib/blob-store.ts'
import type { RouteDeps } from '../routes/deps.ts'
import { flushOutbox, notifyFriendsOfPost, RATE } from './events.ts'
import { checkTemplate, insertListing, listingSummaries, requireListingSlot, requireTemplateCategory, sameRepoRef, searchTextOf, takeListingSlot, withListing, type TemplateSource } from './listings.ts'
import { lockPerson, topReactionsByPost } from './locks.ts'
import { attachMedia, deleteMediaObjects, lockMedia, tagAttached } from './media.ts'
import { applyMentions, deletePostMentions, resolveMentions, syncMentions } from './mentions.ts'
import { selectPeople } from './people.ts'

/** Most model names `usedModels` returns. */
const MODELS_MAX = 50
/** The comments a feed card shows (SPEC §6.4.3). */
const LATEST_PER_POST = 2

/** A stored snapshot younger than this is not refreshed (the GitHub cache time, SPEC §6.5.2). */
const REFRESH_AFTER_MS = 10 * 60_000

/** How far ahead of the server clock a stored `fetchedAt` may be and still count as a real, later refresh. */
const CLOCK_SKEW_MS = 5 * 60_000

const actorOf = (me: SessionUser) => ({ id: me.userId, role: me.role })

const sameRepo = (a: RepoRef, b: RepoRef) =>
  a.owner.toLowerCase() === b.owner.toLowerCase() && a.name.toLowerCase() === b.name.toLowerCase()

/**
 * The repo a new post stores (M6.3 review): only the reference, never a client's GitHub facts. A link post's repo is
 * the one its url names (none when it names none, whatever was sent). The snapshot and a `pages` or `homepage` live
 * site are dropped; an `author` live site stays, since GitHub cannot know it. The card's refresh (`refreshRepo`) fetches
 * the facts later.
 */
function bareRepo(input: NewPostInput): NewPostInput {
  if (input.type !== 'link' && input.type !== 'prompt') return input
  const { repo: sent, ...rest } = input
  const named = input.type === 'link' ? repoRefFromUrl(input.url) : sent
  if (!named) return rest
  const ref: RepoRef = { owner: named.owner, name: named.name, url: `https://github.com/${named.owner}/${named.name}` }
  const author = sent && sameRepo(sent, ref) && sent.liveUrlSource === 'author' && sent.liveUrl
  return { ...rest, repo: author ? { ...ref, liveUrl: author, liveUrlSource: 'author' } : ref } as NewPostInput
}

/** True when `a` and `b` are the same address once written as `URL.href` writes it. */
function sameAddress(a: string, b: string): boolean {
  try {
    return new URL(a).href === new URL(b).href
  } catch {
    return false
  }
}

/** The server's `preview` when a post may store it for `url`: it describes that address, fits the schema, and the address is no repository. */
function previewFor(url: string, preview: LinkPreview | undefined): LinkPreview | undefined {
  if (!preview || repoRefFromUrl(url) || !sameAddress(preview.url, url)) return undefined
  return linkPreviewSchema.safeParse(preview).success ? preview : undefined
}

/**
 * The input a link post is stored from: whatever preview the client sent is dropped, and the server's own is added when
 * it is valid for the post's address and the post is not a repository (its card is the repo card).
 */
function withServerPreview(input: NewPostInput, preview: LinkPreview | undefined): NewPostInput {
  if (input.type !== 'link') return input
  const { preview: _sent, ...rest } = input
  const valid = rest.repo ? undefined : previewFor(rest.url, preview)
  return valid ? { ...rest, preview: valid } : rest
}

/** The viewer's cursor, decoded. A cursor that is not exactly what `encodeCursor` makes is `invalid` (400), never a 500. */
function readCursor(before: string | undefined): { createdAt: string; id: string } | undefined {
  if (before === undefined) return undefined
  const cursor = decodeCursor(before)
  if (!cursor) throw new DataError('invalid', 'Invalid cursor')
  return cursor
}

/** The viewer's reactions other than `like`, by post id (a liked post missing here is a plain like, UX-spec §9.1). */
function reactionOfRows(rows: { postId: string; reaction: string }[]): Record<string, Reaction> {
  const out: Record<string, Reaction> = {}
  for (const r of rows) if (isReaction(r.reaction) && r.reaction !== DEFAULT_REACTION) out[r.postId] = r.reaction
  return out
}

/** The images of each post in `ids`, in position order, with the size and type the grid needs (one query). Posts with none are absent. */
async function imagesOf(db: DbOrTx, ids: string[]): Promise<Record<string, PostImageView[]>> {
  if (ids.length === 0) return {}
  const rows = await db
    .select({ image: postImages, m: { width: media.width, height: media.height, mime: media.mime, thumb: media.thumb } })
    .from(postImages)
    .innerJoin(media, eq(media.id, postImages.mediaId))
    .where(inArray(postImages.postId, ids))
    .orderBy(postImages.postId, postImages.position)
  const byPost: Record<string, PostImageView[]> = {}
  for (const r of rows) (byPost[r.image.postId] ??= []).push(toPostImageView(r.image, r.m))
  return byPost
}

/** True when the two lists are the same images, in the same order, with the same descriptions. */
const sameImages = (a: readonly PostImage[], b: readonly PostImage[]) =>
  a.length === b.length && a.every((x, i) => x.mediaId === b[i]!.mediaId && (x.alt ?? '') === (b[i]!.alt ?? ''))

/** Which post types take images, and the fewest they must keep (IM-spec §1). */
const MIN_IMAGES: Record<string, number | undefined> = { image: 1, prompt: 0, link: 0, code: 0 }

/**
 * `blobs` is a thunk, called only when images are involved (an attach, a removal or a delete of a post that had some), so
 * a server with no storage configured still serves every post that has none.
 */
export function createPostsServer(
  db: Db,
  opts: { now?: () => Date; blobs?: () => BlobStore | undefined; hub?: RouteDeps['hub']; github?: TemplateSource } = {},
) {
  const now = () => opts.now?.() ?? new Date()
  const store = () => opts.blobs?.()

  /**
   * Writes `images` as the post's list in `tx`: locks every row it will delete or attach in one ordered statement (before any
   * delete, so two edits that swap images can't deadlock), attaches the ones that are new (ready, the author's, unattached),
   * deletes the rows of the ones that left, and rewrites `post_images`. Returns `removed` (the caller deletes their objects after
   * the commit) and `added` (the caller tags them `attached` with `tagAttached`, as the last statement of its transaction).
   */
  async function writeImages(
    tx: Tx,
    post: { id: string; authorId: string },
    images: PostImage[],
    current: PostImageView[],
    at: Date,
  ): Promise<{ removed: string[]; added: string[] }> {
    const keep = new Set(current.map((i) => i.mediaId))
    const next = new Set(images.map((i) => i.mediaId))
    const added = images.filter((i) => !keep.has(i.mediaId)).map((i) => i.mediaId)
    const removed = current.filter((i) => !next.has(i.mediaId)).map((i) => i.mediaId)
    await lockMedia(tx, post.authorId, [...removed, ...added])
    await tx.delete(postImages).where(eq(postImages.postId, post.id))
    if (removed.length > 0) await tx.delete(media).where(inArray(media.id, removed))
    await attachMedia(tx, post.authorId, 'post', added, at)
    if (images.length > 0) {
      await tx
        .insert(postImages)
        .values(images.map((image, position) => ({ postId: post.id, mediaId: image.mediaId, position, alt: image.alt ?? null })))
    }
    return { removed, added }
  }

  /** The newest liker of each of `ids` that has one, in one query whatever the number of posts. */
  async function latestLikers(ids: string[]): Promise<Record<string, User>> {
    const rows = await db
      .selectDistinctOn([likes.postId], { postId: likes.postId, u: user, p: profiles })
      .from(likes)
      .innerJoin(user, eq(user.id, likes.userId))
      .innerJoin(profiles, eq(profiles.userId, likes.userId))
      .where(inArray(likes.postId, ids))
      .orderBy(likes.postId, desc(likes.createdAt), desc(likes.userId))
    return Object.fromEntries(rows.map((r) => [r.postId, toUser(r.u, r.p)]))
  }

  /** The people with `ids`, by id, in one query. */
  async function peopleById(ids: string[]): Promise<Record<string, User>> {
    const rows = await selectPeople(db).where(inArray(user.id, ids))
    return Object.fromEntries(rows.map((r) => [r.u.id, toUser(r.u, r.p)]))
  }

  /** One page of `where`, newest first, with its authors, the viewer's likes and reactions, the top reactions, the 2 latest comments and the newest liker per post (8 queries with the listing summaries, any page size). */
  async function page(me: SessionUser, where: SQL | undefined, q: { limit: number; before?: string }): Promise<FeedPageWire> {
    if (!Number.isInteger(q.limit) || q.limit < 1 || q.limit > LIMITS.feedPageMax) throw new DataError('invalid', 'Invalid page size')
    const cursor = readCursor(q.before)
    const rows = await db
      .select({
        post: posts,
        // Microsecond precision, so the cursor equals the stored value exactly, not its millisecond rounding.
        cursorAt: sql<string>`to_char(${posts.createdAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
      })
      .from(posts)
      .where(
        and(
          where,
          cursor ? sql`(${posts.createdAt}, ${posts.id}) < (${cursor.createdAt}::timestamptz, ${cursor.id})` : undefined,
        ),
      )
      .orderBy(desc(posts.createdAt), desc(posts.id))
      .limit(q.limit + 1)

    const hasMore = rows.length > q.limit
    const shown = rows.slice(0, q.limit)
    const last = shown[shown.length - 1]
    const nextCursor = hasMore && last ? encodeCursor({ createdAt: last.cursorAt, id: last.post.id }) : null
    if (shown.length === 0) return { items: [], hasMore: false, nextCursor: null, likedIds: [], reactionOf: {}, latestComments: {}, latestLiker: {}, authors: {} }

    const ids = shown.map((r) => r.post.id)
    const imageViews = await imagesOf(db, ids)
    const withoutListing = shown.map((r) => toPost(r.post, imageViews[r.post.id]))
    const summaries = await listingSummaries(db, withoutListing, me.userId)
    const top = await topReactionsByPost(db, ids)
    const items = withoutListing.map((p) => ({ ...withListing(p, summaries), ...(top[p.id] ? { topReactions: top[p.id] } : {}) }))
    const liked = await db
      .select({ postId: likes.postId, reaction: likes.reaction })
      .from(likes)
      .where(and(eq(likes.userId, me.userId), inArray(likes.postId, ids)))
    const ranked = db
      .select({
        ...getTableColumns(comments),
        rank: sql<number>`row_number() over (partition by ${comments.postId} order by ${comments.createdAt} desc, ${comments.id} desc)`.as('rank'),
      })
      .from(comments)
      .where(inArray(comments.postId, ids))
      .as('ranked')
    const latest = await db
      .select()
      .from(ranked)
      .where(lte(ranked.rank, LATEST_PER_POST))
      .orderBy(ranked.postId, ranked.createdAt, ranked.id)

    const latestComments: Record<string, Comment[]> = {}
    for (const { rank: _rank, ...row } of latest) (latestComments[row.postId] ??= []).push(toComment(row))
    return {
      items,
      hasMore,
      nextCursor,
      likedIds: liked.map((r) => r.postId),
      reactionOf: reactionOfRows(liked),
      latestComments,
      latestLiker: await latestLikers(ids),
      authors: await peopleById([...new Set(items.map((p) => p.authorId))]),
    }
  }

  /** The post rows with `FOR NO KEY UPDATE`: edits of one post run one at a time. */
  async function lockedRow(tx: Tx, id: string): Promise<PostRow> {
    const [row] = await tx.select().from(posts).where(eq(posts.id, id)).for('no key update')
    if (!row) throw new DataError('not_found', 'Post not found')
    return row
  }

  async function requireAuthor(authorId: string): Promise<void> {
    const [found] = await db.select({ id: profiles.userId }).from(profiles).where(eq(profiles.userId, authorId))
    if (!found) throw new DataError('not_found', 'Person not found')
  }

  return {
    /** How many prompt posts, posts with a repo and posts of any type one person has. An unknown person is `not_found`. */
    async countsByAuthor(authorId: string): Promise<PostCounts> {
      await requireAuthor(authorId)
      const [row] = await db
        .select({
          prompts: sql<number>`(count(*) filter (where ${posts.type} = 'prompt'))::int`,
          projects: sql<number>`(count(*) filter (where ${posts.hasRepo}))::int`,
          posts: sql<number>`(count(*))::int`,
        })
        .from(posts)
        .where(eq(posts.authorId, authorId))
      return row!
    },

    /** `everyone` = all posts; `friends` = the viewer's friends plus the viewer. Newest first, keyset-paginated. */
    async feed(me: SessionUser, q: FeedQuery): Promise<FeedPageWire> {
      const parsed = feedQuerySchema.safeParse(q)
      if (!parsed.success) throw new DataError('invalid', 'Invalid feed query')
      const { tab, filter, limit, before } = parsed.data
      const friendsOnly =
        tab === 'friends'
          ? or(
              eq(posts.authorId, me.userId),
              inArray(posts.authorId, db.select({ id: friendships.userB }).from(friendships).where(eq(friendships.userA, me.userId))),
              inArray(posts.authorId, db.select({ id: friendships.userA }).from(friendships).where(eq(friendships.userB, me.userId))),
            )
          : undefined
      // The SQL twin of `matchesFilter` (shared/rules/feed.ts); `has_repo` is set from the repo on create.
      const byFilter = filter === 'prompts' ? eq(posts.type, 'prompt') : filter === 'projects' ? eq(posts.hasRepo, true) : undefined
      return page(me, and(friendsOnly, byFilter), { limit, ...(before !== undefined ? { before } : {}) })
    },

    /** One person's posts (with `projects`, those with a repo), newest first. An unknown person is `not_found`. */
    async byAuthor(me: SessionUser, authorId: string, q: { limit: number; before?: string; filter?: 'projects' }): Promise<FeedPageWire> {
      await requireAuthor(authorId)
      const byFilter = q.filter === 'projects' ? eq(posts.hasRepo, true) : undefined
      return page(me, and(eq(posts.authorId, authorId), byFilter), q)
    },

    /** One post. `viewerId` decides whether an unlisted listing shows: only its author sees it. */
    async get(id: string, viewerId?: string): Promise<PostWire | undefined> {
      const [row] = await db.select().from(posts).where(eq(posts.id, id))
      if (!row) return undefined
      const post = toPost(row, (await imagesOf(db, [id]))[id])
      const top = (await topReactionsByPost(db, [id]))[id]
      const mine = viewerId ? await db.select({ postId: likes.postId, reaction: likes.reaction }).from(likes).where(and(eq(likes.postId, id), eq(likes.userId, viewerId))) : []
      return {
        ...withListing(post, await listingSummaries(db, [post], viewerId)),
        ...(top ? { topReactions: top } : {}),
        latestLiker: await latestLikers([id]),
        reactionOf: reactionOfRows(mine),
      }
    },

    /**
     * Validates, rate-limits per person, inserts with counters at 0 and alerts the friends, in one transaction. A link
     * post's `preview` comes only from `preview` (what the server read from the page, SPEC §6.6): one in the input is
     * ignored, since a client could make a card that says anything. It is kept only when it describes the post's address.
     */
    async create(me: SessionUser, input: NewPostInput, preview?: LinkPreview): Promise<Post> {
      const parsed = newPostInputSchema.safeParse(input)
      if (!parsed.success) throw new DataError('invalid', parsed.error.issues[0]?.message ?? 'Invalid post')
      const at = now()
      const stored = withServerPreview(bareRepo(parsed.data), preview)
      const images = 'images' in stored ? (stored.images ?? []) : []
      // The listing is written in this transaction (MK-spec §2). Whether it can be, and the repo's template flag (a GitHub
      // call), are settled before it opens.
      const listing = 'listing' in stored ? stored.listing : undefined
      let isTemplate = false
      if (listing) {
        const shape = { type: stored.type, ...('repo' in stored && stored.repo ? { repo: stored.repo } : {}) }
        if (!isListable(shape)) throw new DataError('invalid', 'This post cannot be listed', 'not_listable')
        await requireListingSlot(db, me.userId, at) // before the GitHub call; the exact take is in the transaction
        isTemplate = await checkTemplate(opts.github, templateRepoOf(shape), undefined)
        requireTemplateCategory(listing, isTemplate)
      }
      const outbox = new Outbox()
      const created = await db.transaction(async (tx) => {
        await lockPerson(tx, me.userId)
        const since = new Date(at.getTime() - RATE.posts.windowMin * 60_000)
        const [recent] = await tx
          .select({ n: sql<number>`count(*)::int` })
          .from(posts)
          .where(and(eq(posts.authorId, me.userId), gt(posts.createdAt, since)))
        if ((recent?.n ?? 0) >= RATE.posts.max) throw new DataError('rate_limited', 'You are posting too fast. Try again in a few minutes.')
        const mentioned = stored.caption ? await resolveMentions(tx, 'post', stored.caption) : undefined
        const [row] = await tx
          .insert(posts)
          .values(postRow(me.userId, mentioned ? ({ ...stored, caption: mentioned.text } as NewPostInput) : stored, at))
          .returning()
        if (!row) throw new DataError('server', 'Insert failed')
        if (mentioned) await applyMentions(tx, { type: 'post', id: row.id, postId: row.id, authorId: me.userId }, mentioned.ids, at, outbox)
        if (listing) {
          await takeListingSlot(tx, me.userId, at)
          await insertListing(tx, row, listing, isTemplate, at)
        }
        const written = images.length > 0 ? await writeImages(tx, row, images, [], at) : undefined
        await notifyFriendsOfPost(tx, me.userId, row.id, at, outbox)
        outbox.add({ t: 'feed.posted', authorId: me.userId })
        const post = withListing(toPost(row, (await imagesOf(tx, [row.id]))[row.id]), await listingSummaries(tx, [row], me.userId))
        if (written) await tagAttached(store, written.added) // last: before the commit, after everything that can fail on the input
        return post
      })
      await flushOutbox(db, opts, outbox)
      return created
    },

    /**
     * Edits the caption, the type-specific text fields and the images of the author's own post (not even an admin may).
     * Fields the post's type does not have are `invalid`; an edit that changes nothing leaves `edited_at` alone.
     * `images` is the whole new list: ids already on the post keep their media, new ones must be ready, the author's and
     * unattached (tagged `attached` before the commit), and the ones left out are deleted with their rows in this
     * transaction and their objects after the commit (a failed object delete is logged by name and left for the orphans
     * script). An Image post keeps at least one.
     */
    async update(me: SessionUser, id: string, patch: PostPatch, preview?: LinkPreview): Promise<Post> {
      const parsed = postPatchSchema.safeParse(patch)
      if (!parsed.success) throw new DataError('invalid', parsed.error.issues[0]?.message ?? 'Invalid edit')
      const fields = parsed.data
      if (Object.values(fields).every((v) => v === undefined)) throw new DataError('invalid', 'Nothing to change')
      const at = now()
      const outbox = new Outbox()

      // A listed post's `is_template` is read again when the post is saved (MK-spec §2): GitHub is asked before the
      // transaction, for the repo the post will have afterwards, and only for the author's own listed post.
      const [before] = await db
        .select({ post: posts, listing: listings })
        .from(posts)
        .leftJoin(listings, eq(listings.postId, posts.id))
        .where(eq(posts.id, id))
      let checked: { repo: RepoRef; isTemplate: boolean } | undefined
      if (before?.listing && before.listing.unlistedAt === null && before.post.authorId === me.userId) {
        const stored = (before.post.body as { repo?: RepoRef }).repo
        const next = fields.url !== undefined && before.post.type === 'link' ? repoRefFromUrl(fields.url) : stored
        // The stored flag belongs to the stored repo: another repo starts from none.
        if (next) checked = { repo: next, isTemplate: await checkTemplate(opts.github, next, sameRepoRef(next, stored) ? before.listing.isTemplate : undefined) }
      }

      const result = await db.transaction(async (tx) => {
        const row = await lockedRow(tx, id)
        if (!canEditPost(actorOf(me), toPost(row))) throw new DataError('forbidden', 'Only the author can edit a post')

        const allowed: Record<string, readonly string[]> = {
          text: ['caption'],
          video: ['caption'],
          image: ['caption', 'images'],
          link: ['caption', 'url', 'images'],
          prompt: ['caption', 'prompt', 'model', 'output', 'images'],
          code: ['caption', 'code', 'language', 'sourceUrl', 'images'],
        }
        for (const [key, value] of Object.entries(fields)) {
          if (value !== undefined && !allowed[row.type]?.includes(key)) throw new DataError('invalid', `A ${row.type} post has no ${key}`)
        }
        if (fields.images !== undefined && fields.images.length < (MIN_IMAGES[row.type] ?? 0)) {
          throw new DataError('invalid', 'An image post needs at least one image')
        }

        const body: Record<string, unknown> = { ...row.body }
        let caption = row.caption
        if (fields.caption !== undefined) {
          if (row.type === 'text' && fields.caption.trim().length === 0) throw new DataError('invalid', 'caption_required')
          const source = { type: 'post', id, postId: id, authorId: row.authorId } as const
          const text = await syncMentions(tx, source, fields.caption, at, outbox) // '' removes every mention
          caption = text === '' ? null : text
        }
        if (fields.prompt !== undefined) body.prompt = fields.prompt
        if (fields.code !== undefined) body.code = fields.code // as sent: no trimming, CRLF and tabs stay
        for (const key of ['model', 'output', 'language', 'sourceUrl'] as const) {
          const value = fields[key]
          if (value === undefined) continue
          if (value === '') delete body[key]
          else body[key] = value
        }
        let hasRepo = row.hasRepo
        if (fields.url !== undefined && fields.url !== body.url) {
          body.url = fields.url
          delete body.preview // it describes the old address
          const fresh = previewFor(fields.url, preview) // the server's, for the new address
          if (fresh) body.preview = fresh
          // The repo follows the address; the same repository keeps what is known about it.
          const next = repoRefFromUrl(fields.url)
          const current = body.repo as RepoRef | undefined
          const same = next && current && `${next.owner}/${next.name}`.toLowerCase() === `${current.owner}/${current.name}`.toLowerCase()
          if (!next) delete body.repo
          else if (!same) body.repo = next
          hasRepo = next !== null
        }

        const [listing] = await tx.select().from(listings).where(eq(listings.postId, id))
        // A listed link post stays a repository (the market lists repos), else "Remove it from the market first".
        if (listing && listing.unlistedAt === null && row.type === 'link' && !hasRepo) {
          throw new DataError('conflict', 'Remove it from the market first', 'listed')
        }

        if (listing) {
          // The listing keeps its own copy of what is searched, and the flag of the repo the post names. The flag is the
          // fresh GitHub answer for that repo; with none (GitHub down, or an unlisted listing) the stored flag stays only for
          // the same repo, and another repo (or none) is not a template. This runs even when the post itself does not change.
          const repo = body.repo as RepoRef | undefined
          const storedRepo = (row.body as { repo?: RepoRef }).repo
          const isTemplate = !repo
            ? false
            : checked && sameRepoRef(checked.repo, repo)
              ? checked.isTemplate
              : sameRepoRef(repo, storedRepo)
                ? listing.isTemplate
                : false
          const searchText = searchTextOf(listing, { caption, body: body as PostBodyJson })
          if (isTemplate !== listing.isTemplate || searchText !== listing.searchText) {
            await tx.update(listings).set({ searchText, isTemplate }).where(eq(listings.postId, id))
          }
        }

        const current = (await imagesOf(tx, [id]))[id] ?? []
        const imagesChanged = fields.images !== undefined && !sameImages(current, fields.images)
        const changed = caption !== row.caption || JSON.stringify(body) !== JSON.stringify(row.body) || imagesChanged
        const withSummary = async (post: Post) => withListing(post, await listingSummaries(tx, [row], me.userId))
        if (!changed) return { post: await withSummary(toPost(row, current)), removed: [] as string[] }
        const written = imagesChanged ? await writeImages(tx, row, fields.images!, current, at) : undefined
        const [updated] = await tx
          .update(posts)
          .set({ caption, body: body as PostBodyJson, hasRepo, editedAt: at })
          .where(eq(posts.id, id))
          .returning()
        const post = await withSummary(toPost(updated!, (await imagesOf(tx, [id]))[id]))
        if (written) await tagAttached(store, written.added) // last: see `writeImages`
        return { post, removed: written?.removed ?? [] }
      })
      await flushOutbox(db, opts, outbox) // mention alerts only: an edit moves no counter and is no new post
      await deleteMediaObjects(store, result.removed)
      return result.post
    },

    /**
     * The author or an admin. Comments, likes and alerts of the post go with it (foreign-key cascade), and so do its
     * image rows; the objects are deleted after the commit and a failure there is only logged (left for the orphans script).
     */
    async remove(me: SessionUser, id: string): Promise<void> {
      const outbox = new Outbox()
      const gone = await db.transaction(async (tx) => {
        const row = await lockedRow(tx, id)
        if (!canDeletePost(actorOf(me), toPost(row))) throw new DataError('forbidden', 'Only the author or an admin can delete a post')
        // The post's alerts go with it (foreign key): the people who had one get a new unread count.
        const alerted = await tx.select({ id: notifications.recipientId }).from(notifications).where(eq(notifications.postId, id))
        for (const { id: recipientId } of alerted) outbox.alertChanged(recipientId)
        await deletePostMentions(tx, id) // `mentions.source_id` has no foreign key
        const mediaIds = (await tx.select({ id: postImages.mediaId }).from(postImages).where(eq(postImages.postId, id))).map((r) => r.id)
        await lockMedia(tx, row.authorId, mediaIds) // in id order, before any delete (see `writeImages`)
        await tx.delete(posts).where(eq(posts.id, id))
        if (mediaIds.length > 0) await tx.delete(media).where(inArray(media.id, mediaIds))
        return mediaIds
      })
      await flushOutbox(db, opts, outbox)
      await deleteMediaObjects(store, gone)
    },

    /**
     * Any signed-in person may refresh the GitHub facts of a post's repo (the feed does it when a card is stale), only
     * when `repo` names the same owner and name. The facts come from GitHub through `lookup` (PLAN M6.3), never from the
     * body: the body's `snapshot`, `liveUrl` and `liveUrlSource` are ignored. The live site is GitHub's (Pages, then the
     * homepage, SPEC §6.5.2); when GitHub gives none, an `author` URL stays and any other is dropped. `edited_at` never
     * moves, and a stored snapshot fetched later than this one is kept (unless it is more than 5 minutes ahead of the
     * server clock, which only a client could have written). GitHub is called outside the transaction, and
     * not at all when the post or its repo does not match, or when the stored snapshot is under 10 minutes old (M6.5
     * fix round: many cards refreshing one post cost one GitHub call). Returns the post as stored afterwards.
     */
    async refreshRepo(me: SessionUser, id: string, repo: RepoRef, lookup: (owner: string, name: string) => Promise<RepoInfo>): Promise<Post> {
      const parsed = repoRefSchema.safeParse(repo)
      if (!parsed.success) throw new DataError('invalid', parsed.error.issues[0]?.message ?? 'Invalid repo')
      const incoming = parsed.data
      const repoOf = (body: unknown): RepoRef => {
        const current = (body as { repo?: RepoRef }).repo
        if (!current || current.owner.toLowerCase() !== incoming.owner.toLowerCase() || current.name.toLowerCase() !== incoming.name.toLowerCase()) {
          throw new DataError('invalid', 'That is not this post’s repo')
        }
        return current
      }

      const [found] = await db.select().from(posts).where(eq(posts.id, id))
      if (!found) throw new DataError('not_found', 'Post not found')
      const stored = repoOf(found.body)
      // Fetched under 10 minutes ago (by this server's clock, within the skew): nothing to do, and GitHub is not asked.
      const storedAt = stored.snapshot ? Date.parse(stored.snapshot.fetchedAt) : Number.NaN
      const nowMs = now().getTime()
      if (storedAt > nowMs - REFRESH_AFTER_MS && storedAt <= nowMs + CLOCK_SKEW_MS) return withListing(toPost(found), await listingSummaries(db, [found], me.userId))
      const info = await lookup(stored.owner, stored.name)
      const fetchedAt = now().toISOString()
      const cut = (text: string, max: number) => Array.from(text).slice(0, max).join('')
      const snapshot: NonNullable<RepoRef['snapshot']> = {
        ...(info.description ? { description: cut(info.description, LIMITS.repoDescription) } : {}),
        ...(info.language ? { language: cut(info.language, LIMITS.repoLanguage) } : {}),
        stars: info.stars,
        pushedAt: info.pushedAt,
        defaultBranch: info.defaultBranch,
        fetchedAt,
      }

      return db.transaction(async (tx) => {
        const row = await lockedRow(tx, id)
        const current = repoOf(row.body)
        // A later snapshot (a concurrent refresh) stays, unless it is dated beyond the clock skew: a client-made future
        // date would otherwise block every refresh.
        const currentAt = current.snapshot ? Date.parse(current.snapshot.fetchedAt) : NaN
        if (currentAt > Date.parse(fetchedAt) && currentAt <= now().getTime() + CLOCK_SKEW_MS) return withListing(toPost(row), await listingSummaries(tx, [row], me.userId))
        const { liveUrl: _url, liveUrlSource: _source, snapshot: _old, ...rest } = current
        const live = info.live
          ? { liveUrl: info.live.url, liveUrlSource: info.live.source }
          : current.liveUrlSource === 'author' && current.liveUrl
            ? { liveUrl: current.liveUrl, liveUrlSource: 'author' as const }
            : {}
        const next = repoRefSchema.safeParse({ ...rest, ...live, snapshot })
        if (!next.success) throw new DataError('server', 'GitHub sent facts that do not fit')
        const body = { ...row.body, repo: next.data }
        const [updated] = await tx.update(posts).set({ body: body as PostBodyJson }).where(eq(posts.id, id)).returning()
        return withListing(toPost(updated!), await listingSummaries(tx, [updated!], me.userId))
      })
    },

    /** Model names used in prompt posts, distinct, most recently used first. */
    async usedModels(): Promise<string[]> {
      const model = sql<string>`${posts.body} ->> 'model'`
      const rows = await db
        .select({ model, last: max(posts.createdAt) })
        .from(posts)
        .where(and(eq(posts.type, 'prompt'), isNotNull(model), sql`btrim(${model}) <> ''`))
        .groupBy(model)
        .orderBy(desc(max(posts.createdAt)), model)
        .limit(MODELS_MAX)
      return rows.map((r) => r.model)
    },
  }
}
export type PostsServer = ReturnType<typeof createPostsServer>
