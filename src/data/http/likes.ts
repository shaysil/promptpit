import { DATA_ROUTES } from '@shared/data-api.ts'
import type { LikesRepo } from '../repos'
import type { HttpContext } from './context'
import { keys, patchPost } from './keys'
import * as wire from './wire'

export function createLikes(ctx: HttpContext): LikesRepo {
  const { queryClient } = ctx
  const fetchLiked = async (postId: string) => (await ctx.call('GET', DATA_ROUTES.postLike(postId), wire.liked)).liked

  return {
    async toggle(actorId, postId) {
      await ctx.me(actorId)
      const wasLiked = queryClient.getQueryData<boolean>(keys.hasLiked(postId)) ?? (await fetchLiked(postId))
      const epoch = ctx.session.epoch()
      const key = `like:${postId}`
      ctx.touch(key)
      // A read already on its way must not overwrite the optimistic values. First loads are left alone.
      await Promise.all(
        [keys.hasLiked(postId), keys.post(postId), keys.feeds, keys.userPostsAll, keys.feedHeads].map((queryKey) =>
          queryClient.cancelQueries({ queryKey, predicate: (query) => query.state.data !== undefined }),
        ),
      )
      const delta = wasLiked ? -1 : 1
      queryClient.setQueryData(keys.hasLiked(postId), !wasLiked)
      patchPost(queryClient, postId, (post) => ({ ...post, likeCount: post.likeCount + delta }))
      try {
        const result = await ctx.call(wasLiked ? 'DELETE' : 'PUT', DATA_ROUTES.postLike(postId), wire.likeResult)
        ctx.touch(key)
        queryClient.setQueryData(keys.hasLiked(postId), result.liked)
        patchPost(queryClient, postId, (post) => ({ ...post, likeCount: result.likeCount }))
        ctx.invalidate(keys.post(postId), keys.likers(postId), keys.latestLiker(postId))
        return result
      } catch (error) {
        // After a sign-out or a 401 the cache is already empty; there is nothing to roll back into.
        if (epoch === ctx.session.epoch()) {
          queryClient.setQueryData(keys.hasLiked(postId), wasLiked)
          patchPost(queryClient, postId, (post) => ({ ...post, likeCount: post.likeCount - delta }))
        }
        throw error
      }
    },
    async hasLiked(userId, postId) {
      await ctx.me(userId)
      return fetchLiked(postId)
    },
    likers: (postId) => ctx.call('GET', DATA_ROUTES.postLikers(postId), wire.users),
  }
}
