import { DATA_ROUTES } from '@shared/data-api.ts'
import type { CommentsRepo } from '../repos'
import type { Comment } from '../types'
import type { HttpContext } from './context'
import { keys } from './keys'
import * as wire from './wire'

export function createComments(ctx: HttpContext): CommentsRepo {
  // The feed and profile lists carry `commentCount`, so they refresh too.
  const changed = (postId: string) => {
    ctx.touch(`comment:${postId}`)
    ctx.invalidate(keys.commentsOf(postId), keys.post(postId), keys.feeds, keys.userPostsAll)
  }

  return {
    list: (postId, opts) => ctx.call('GET', DATA_ROUTES.postComments(postId, opts?.latest), wire.comments),
    async add(actorId, postId, body) {
      await ctx.me(actorId)
      const comment = await ctx.call('POST', DATA_ROUTES.postComments(postId), wire.comment, { body })
      changed(postId)
      return comment
    },
    async edit(actorId, id, body) {
      await ctx.me(actorId)
      const comment = await ctx.call('PATCH', DATA_ROUTES.comment(id), wire.comment, { body })
      // The new text shows at once, not the old one until the list is fetched again.
      ctx.queryClient.setQueriesData<Comment[]>({ queryKey: keys.commentsOf(comment.postId) }, (list) =>
        list?.map((c) => (c.id === id ? comment : c)),
      )
      changed(comment.postId)
      return comment
    },
    async remove(actorId, id) {
      await ctx.me(actorId)
      await ctx.call('DELETE', DATA_ROUTES.comment(id), wire.nothing)
      // The answer is empty, so find the post among the cached comment lists; unknown means refresh them all.
      const lists = ctx.queryClient.getQueriesData<Comment[]>({ queryKey: keys.commentsAll })
      const postId = lists.flatMap(([, list]) => list ?? []).find((c) => c.id === id)?.postId
      if (postId) changed(postId)
      else ctx.invalidate(keys.commentsAll, keys.posts, keys.feeds, keys.userPostsAll)
    },
  }
}
