import { DATA_ROUTES, type FeedPageWire } from '@shared/data-api.ts'
import { DataError } from '@shared/domain/errors.ts'
import { DEFAULT_REACTION } from '@shared/rules/reactions.ts'
import type { PostsRepo } from '../repos'
import { lastSignedInId } from '../session-hint'
import type { FeedPage, Post } from '../types'
import { orUndefined, type HttpContext } from './context'
import { dropPost, keys, patchPost } from './keys'
import { createGifThumbs } from './gif-thumbs'
import * as wire from './wire'

const repoOf = (post: Post) => ('repo' in post ? post.repo : undefined)

export function createPosts(ctx: HttpContext, fetchImpl?: typeof fetch): PostsRepo {
  const { queryClient } = ctx
  /** Posts whose repo this session has asked the server to refresh (§6.5.2): at most one request each. */
  const refreshed = new Set<string>()
  /** Asks the server to look for the thumbnails of GIFs (IM.16): it does so only for `?v=thumb`, which the grid never loads for a GIF. */
  const gifThumbs = createGifThumbs(ctx, fetchImpl)

  /** One page request, which also fills the caches the post cards read, so they need no request each. */
  async function page(path: string): Promise<FeedPage> {
    const mark = ctx.mark()
    const epoch = ctx.session.epoch()
    const body: FeedPageWire = await ctx.call('GET', path, wire.feedPage)
    if (epoch === ctx.session.epoch()) {
      for (const [id, author] of Object.entries(body.authors)) {
        if (!ctx.touchedSince(`user:${id}`, mark)) queryClient.setQueryData(keys.user(id), author)
      }
      const likedIds = new Set(body.likedIds)
      for (const { id } of body.items) {
        if (!ctx.touchedSince(`like:${id}`, mark)) {
          // `reactionOf` lists only the reactions other than `like`, so a liked id without one is a plain like.
          queryClient.setQueryData(keys.hasLiked(id), likedIds.has(id) ? (body.reactionOf[id] ?? DEFAULT_REACTION) : null)
          queryClient.setQueryData(keys.latestLiker(id), body.latestLiker[id] ?? null)
        }
        if (!ctx.touchedSince(`comment:${id}`, mark)) {
          queryClient.setQueryData(keys.comments(id, 2), body.latestComments[id] ?? [])
        }
      }
      gifThumbs.watch(body.items, epoch)
    }
    return { items: body.items, hasMore: body.hasMore, nextCursor: body.nextCursor }
  }

  // A poll still on its way read the feed from before the write: merging it would drop or bring back a post.
  const dropPolls = () => queryClient.cancelQueries({ queryKey: keys.feedHeads })

  const changed = async () => {
    await dropPolls()
    ctx.invalidate(keys.feeds, keys.userPostsAll, keys.userProjectsAll, keys.posts, keys.models, keys.live, keys.postCountsAll)
  }

  /** A refused edit or delete means this copy of the post is out of date: read it again. */
  async function onOwnPost<T>(write: Promise<T>): Promise<T> {
    try {
      return await write
    } catch (error) {
      if (error instanceof DataError && (error.code === 'forbidden' || error.code === 'not_found')) await changed()
      throw error
    }
  }

  return {
    async feed(viewerId, q) {
      // The member this device last saw signed in reads at once, without waiting for the session read: the route
      // answers for the cookie's owner whoever is named here, and the screen shows nothing until the session is known.
      if (viewerId !== lastSignedInId()) await ctx.me(viewerId)
      return page(DATA_ROUTES.feed(q))
    },
    byAuthor: (authorId, limit, before, filter) => page(DATA_ROUTES.userPosts(authorId, { limit, before, filter })),
    async get(id) {
      const mark = ctx.mark()
      const epoch = ctx.session.epoch()
      const body = await orUndefined(ctx.call('GET', DATA_ROUTES.post(id), wire.postWire))
      if (!body) return undefined
      const { latestLiker, reactionOf, ...post } = body
      if (epoch === ctx.session.epoch() && !ctx.touchedSince(`like:${id}`, mark)) {
        queryClient.setQueryData(keys.latestLiker(id), latestLiker[id] ?? null)
        // Only a reaction other than `like` is told here, so a post read can only raise the cached reaction to a non-like one;
        // `useMyReaction`'s own read (GET like) corrects a stale value, and a person with no entry here is left as cached.
        if (reactionOf[id]) queryClient.setQueryData(keys.hasLiked(id), reactionOf[id])
      }
      if (epoch === ctx.session.epoch()) gifThumbs.watch([post], epoch)
      return post
    },
    async create(authorId, input) {
      await ctx.me(authorId)
      const post = await ctx.call('POST', DATA_ROUTES.posts(), wire.post, input)
      // A post can be listed in the same request, and a listing's card and the popular list read the post.
      ctx.invalidate(keys.marketLists, keys.marketPopular)
      await changed()
      return post
    },
    async update(actorId, id, patch) {
      await ctx.me(actorId)
      const post = await onOwnPost(ctx.call('PATCH', DATA_ROUTES.post(id), wire.post, patch))
      // An edit of the images changes what the person has stored (the server deletes the removed ones).
      if (patch.images) ctx.invalidate(keys.mediaUsage, keys.mediaCohort)
      // A listed post's search text and card (preview, repo) come from the post.
      ctx.invalidate(keys.marketLists, keys.marketPopular)
      await changed()
      patchPost(queryClient, id, () => post)
      return post
    },
    async remove(actorId, id) {
      await ctx.me(actorId)
      await onOwnPost(ctx.call('DELETE', DATA_ROUTES.post(id), wire.nothing))
      ctx.invalidate(keys.mediaUsage, keys.mediaCohort) // the post's images are deleted with it
      await dropPolls()
      // Gone from the screen now, not when the feed has been read again (which may fail).
      dropPost(queryClient, id)
      queryClient.removeQueries({ queryKey: keys.post(id) })
      // The post's listing, saves and ratings go with it.
      queryClient.removeQueries({ queryKey: keys.listing(id) })
      ctx.invalidate(keys.marketLists, keys.marketPopular)
      ctx.invalidate(keys.feeds, keys.userPostsAll, keys.userProjectsAll, keys.models, keys.notifications, keys.live, keys.postCountsAll)
    },
    async refreshRepoRef(postId, repo) {
      // Once per post in this session: every mounted copy of a card (feed, profile, post page) asks, one request goes.
      if (refreshed.has(postId)) return
      refreshed.add(postId)
      const post = await ctx.call('PUT', DATA_ROUTES.postRepo(postId), wire.post, repo)
      // Only this post's repo changes, in place: no feed is read again. The rest of the answer may be older than the
      // cache (a like, comment or edit made while the PUT was on its way), so it is not copied. Live this week
      // follows a live URL that changed.
      const fresh = repoOf(post)
      let liveChanged = false
      const replace = (old: Post): Post => {
        if (old.id !== postId || !fresh || (old.type !== 'link' && old.type !== 'prompt')) return old
        liveChanged ||= old.repo?.liveUrl !== fresh.liveUrl
        return { ...old, repo: fresh }
      }
      patchPost(queryClient, postId, replace)
      queryClient.setQueriesData<Post[]>({ queryKey: keys.userProjectsAll }, (items) => items?.map(replace))
      if (liveChanged) ctx.invalidate(keys.live)
    },
    usedModels: () => ctx.call('GET', DATA_ROUTES.models(), wire.strings),
    countsByAuthor: (authorId) => ctx.call('GET', DATA_ROUTES.userPostCounts(authorId), wire.postCounts),
  }
}
