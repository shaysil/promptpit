import { DATA_ROUTES } from '@shared/data-api.ts'
import type { Post, User } from '@shared/domain/types.ts'
import type { LikesRepo } from '../repos'
import type { HttpContext } from './context'
import { keys, patchPost } from './keys'
import * as wire from './wire'

/** What one post's likes are doing here: the last answer of the server, the latest wish and what the cache shows. */
interface Channel {
  /** The session this channel started in: after a sign-out or a switch it sends nothing and writes nothing. */
  epoch: number
  /** The state the server last confirmed. */
  confirmed: boolean
  /** What the person last asked for: the last tap wins. */
  desired: boolean
  /** The state the cache shows. */
  shown: boolean
  /** False until the first tap has stopped the reads on their way and shown its change. */
  ready: boolean
  /** Your name on the likers line before an unlike took it away. */
  liker?: User
}

export function createLikes(ctx: HttpContext): LikesRepo {
  const { queryClient } = ctx
  const fetchLiked = async (postId: string) => (await ctx.call('GET', DATA_ROUTES.postLike(postId), wire.liked)).liked
  // One request at a time for each post: taps while it is on its way only change `desired`.
  const channels = new Map<string, Channel>()

  /** The channel of a post, unless it belongs to a session that is over (that one only winds down). */
  const live = (postId: string) => {
    const channel = channels.get(postId)
    return channel && channel.epoch === ctx.session.epoch() ? channel : undefined
  }

  const cachedCount = (postId: string) => queryClient.getQueryData<Post>(keys.post(postId))?.likeCount ?? 0

  /** Shows `desired` in the cache, with the change of the counts (one more or one less) and the likers line. */
  function show(actorId: string, postId: string, channel: Channel) {
    if (channel.shown === channel.desired) return
    channel.shown = channel.desired
    queryClient.setQueryData(keys.hasLiked(postId), channel.desired)
    patchPost(queryClient, postId, (post) => ({ ...post, likeCount: post.likeCount + (channel.desired ? 1 : -1) }))
    const liker = queryClient.getQueryData<User | null>(keys.latestLiker(postId))
    if (!channel.desired && liker?.id === actorId) {
      channel.liker = liker
      queryClient.setQueryData(keys.latestLiker(postId), null)
    }
  }

  return {
    async toggle(actorId, postId) {
      await ctx.me(actorId)
      const epoch = ctx.session.epoch()
      const open = live(postId)
      if (open) {
        open.desired = !open.desired
        if (open.ready) show(actorId, postId, open)
        return { liked: open.desired, likeCount: cachedCount(postId) }
      }
      const wasLiked = queryClient.getQueryData<boolean>(keys.hasLiked(postId)) ?? (await fetchLiked(postId))
      // A tap during the read above made its own channel: join it.
      // The person changed during the read: it is not theirs to act on.
      if (epoch !== ctx.session.epoch()) return { liked: wasLiked, likeCount: cachedCount(postId) }
      const raced = live(postId)
      if (raced) {
        raced.desired = !raced.desired
        if (raced.ready) show(actorId, postId, raced)
        return { liked: raced.desired, likeCount: cachedCount(postId) }
      }
      const channel: Channel = { epoch, confirmed: wasLiked, desired: !wasLiked, shown: wasLiked, ready: false }
      channels.set(postId, channel)
      const over = () => epoch !== ctx.session.epoch()
      const key = `like:${postId}`
      let last: { liked: boolean; likeCount: number } | undefined
      try {
        ctx.touch(key)
        // A read already on its way must not overwrite the optimistic values. First loads are left alone.
        await Promise.all(
          [keys.hasLiked(postId), keys.post(postId), keys.feeds, keys.userPostsAll, keys.feedHeads].map((queryKey) =>
            queryClient.cancelQueries({ queryKey, predicate: (query) => query.state.data !== undefined }),
          ),
        )
        if (over()) return { liked: channel.confirmed, likeCount: cachedCount(postId) }
        channel.ready = true
        show(actorId, postId, channel)
        // The last intent wins: send again until the server agrees with what the person wants now.
        while (channel.desired !== channel.confirmed) {
          last = await ctx.call(channel.desired ? 'PUT' : 'DELETE', DATA_ROUTES.postLike(postId), wire.likeResult)
          // After a sign-out or a switch the cache belongs to someone else: no more requests, no writes.
          if (over()) return last
          ctx.touch(key)
          channel.confirmed = last.liked
          // The server's count is for its own state; a tap since then is one more or one less.
          const ahead = channel.shown === last.liked ? 0 : channel.shown ? 1 : -1
          queryClient.setQueryData(keys.hasLiked(postId), channel.shown)
          patchPost(queryClient, postId, (post) => ({ ...post, likeCount: last!.likeCount + ahead }))
        }
        ctx.invalidate(keys.post(postId), keys.likers(postId), keys.latestLiker(postId))
        return last ?? { liked: channel.confirmed, likeCount: cachedCount(postId) }
      } catch (error) {
        // After a sign-out or a 401 the cache is already empty; there is nothing to roll back into.
        if (!over()) {
          const back = channel.confirmed === channel.shown ? 0 : channel.confirmed ? 1 : -1
          queryClient.setQueryData(keys.hasLiked(postId), channel.confirmed)
          patchPost(queryClient, postId, (post) => ({ ...post, likeCount: post.likeCount + back }))
          if (channel.liker && channel.confirmed) queryClient.setQueryData(keys.latestLiker(postId), channel.liker)
        }
        throw error
      } finally {
        if (channels.get(postId) === channel) channels.delete(postId)
      }
    },
    async hasLiked(userId, postId) {
      await ctx.me(userId)
      return fetchLiked(postId)
    },
    likers: async (postId) => (await ctx.call('GET', DATA_ROUTES.postLikers(postId), wire.likers)).items.map((item) => item.user),
  }
}
