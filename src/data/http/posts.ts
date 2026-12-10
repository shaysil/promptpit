import { DATA_ROUTES, type FeedPageWire } from '@shared/data-api.ts'
import { DataError } from '@shared/domain/errors.ts'
import type { PostsRepo } from '../repos'
import type { FeedPage } from '../types'
import { orUndefined, type HttpContext } from './context'
import { dropPost, keys, patchPost } from './keys'
import * as wire from './wire'

export function createPosts(ctx: HttpContext): PostsRepo {
  const { queryClient } = ctx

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
          queryClient.setQueryData(keys.hasLiked(id), likedIds.has(id))
          queryClient.setQueryData(keys.latestLiker(id), body.latestLiker[id] ?? null)
        }
        if (!ctx.touchedSince(`comment:${id}`, mark)) {
          queryClient.setQueryData(keys.comments(id, 2), body.latestComments[id] ?? [])
        }
      }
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
      await ctx.me(viewerId)
      return page(DATA_ROUTES.feed(q))
    },
    byAuthor: (authorId, limit, before, filter) => page(DATA_ROUTES.userPosts(authorId, { limit, before, filter })),
    async get(id) {
      const mark = ctx.mark()
      const epoch = ctx.session.epoch()
      const body = await orUndefined(ctx.call('GET', DATA_ROUTES.post(id), wire.postWire))
      if (!body) return undefined
      const { latestLiker, ...post } = body
      if (epoch === ctx.session.epoch() && !ctx.touchedSince(`like:${id}`, mark)) {
        queryClient.setQueryData(keys.latestLiker(id), latestLiker[id] ?? null)
      }
      return post
    },
    async create(authorId, input) {
      await ctx.me(authorId)
      const post = await ctx.call('POST', DATA_ROUTES.posts(), wire.post, input)
      await changed()
      return post
    },
    async update(actorId, id, patch) {
      await ctx.me(actorId)
      const post = await onOwnPost(ctx.call('PATCH', DATA_ROUTES.post(id), wire.post, patch))
      await changed()
      patchPost(queryClient, id, () => post)
      return post
    },
    async remove(actorId, id) {
      await ctx.me(actorId)
      await onOwnPost(ctx.call('DELETE', DATA_ROUTES.post(id), wire.nothing))
      await dropPolls()
      // Gone from the screen now, not when the feed has been read again (which may fail).
      dropPost(queryClient, id)
      queryClient.removeQueries({ queryKey: keys.post(id) })
      ctx.invalidate(keys.feeds, keys.userPostsAll, keys.userProjectsAll, keys.models, keys.notifications, keys.live, keys.postCountsAll)
    },
    async refreshRepoRef(postId, repo) {
      await ctx.call('PUT', DATA_ROUTES.postRepo(postId), wire.nothing, repo)
      ctx.invalidate(keys.feeds, keys.userPostsAll, keys.userProjectsAll, keys.post(postId), keys.live)
    },
    usedModels: () => ctx.call('GET', DATA_ROUTES.models(), wire.strings),
    countsByAuthor: (authorId) => ctx.call('GET', DATA_ROUTES.userPostCounts(authorId), wire.postCounts),
  }
}
