// Likes and reactions over HTTP (PLAN UX.4, UX-spec §8.8, §9.4). A like is the `like` reaction; a person has one reaction for a
// post, or none. A tap or a choice shows at once, one request at a time goes out for each post, and the last wish wins.
import { DATA_ROUTES, type LikeResult } from '@shared/data-api.ts'
import type { Post, Reaction, User } from '@shared/domain/types.ts'
import { DEFAULT_REACTION, nextAfterTap } from '@shared/rules/reactions.ts'
import type { LikesRepo } from '../repos'
import type { HttpContext } from './context'
import { keys, patchPost, withTopReactions } from './keys'
import * as wire from './wire'

/** What one post's reactions are doing here: the last answer of the server, the latest wish and what the cache shows. */
interface Channel {
  /** The session this channel started in: after a sign-out or a switch it sends nothing and writes nothing. */
  epoch: number
  /** The reaction the server last confirmed (`null`: none). Where a refusal rolls back to. */
  confirmed: Reaction | null
  /** What the person last asked for: the last tap or choice wins. */
  desired: Reaction | null
  /** The reaction the cache shows. */
  shown: Reaction | null
  /** False until the first tap has stopped the reads on their way and shown its change. */
  ready: boolean
  /** Your name on the likers line before an unlike took it away. */
  liker?: User
}

/** One more like, one less, or the same number: a replaced reaction does not change the count. */
const weight = (reaction: Reaction | null) => (reaction === null ? 0 : 1)

export function createLikes(ctx: HttpContext): LikesRepo {
  const { queryClient } = ctx
  const fetchReaction = async (postId: string): Promise<Reaction | null> => {
    const state = await ctx.call('GET', DATA_ROUTES.postLike(postId), wire.liked)
    return state.liked ? (state.reaction ?? DEFAULT_REACTION) : null
  }
  // One request at a time for each post: taps while it is on its way only change `desired`.
  const channels = new Map<string, Channel>()

  /** The channel of a post, unless it belongs to a session that is over (that one only winds down). */
  const live = (postId: string) => {
    const channel = channels.get(postId)
    return channel && channel.epoch === ctx.session.epoch() ? channel : undefined
  }

  const cachedCount = (postId: string) => queryClient.getQueryData<Post>(keys.post(postId))?.likeCount ?? 0
  const outcome = (postId: string, reaction: Reaction | null): LikeResult => ({
    liked: reaction !== null,
    likeCount: cachedCount(postId),
    ...(reaction ? { reaction } : {}),
  })
  const reactionOf = (answer: LikeResult): Reaction | null => (answer.liked ? (answer.reaction ?? DEFAULT_REACTION) : null)

  /** Shows `desired` in the cache, with the change of the counts (one more or one less) and the likers line. */
  function show(actorId: string, postId: string, channel: Channel) {
    if (channel.shown === channel.desired) return
    const change = weight(channel.desired) - weight(channel.shown)
    channel.shown = channel.desired
    queryClient.setQueryData(keys.hasLiked(postId), channel.desired)
    if (change !== 0) patchPost(queryClient, postId, (post) => ({ ...post, likeCount: post.likeCount + change }))
    const liker = queryClient.getQueryData<User | null>(keys.latestLiker(postId))
    if (channel.desired === null && liker?.id === actorId) {
      channel.liker = liker
      queryClient.setQueryData(keys.latestLiker(postId), null)
    }
  }

  /** Taps and choices share the channel: `wish` turns the reaction the person wants now into the one they want next. */
  async function change(
    actorId: string,
    postId: string,
    wish: (current: Reaction | null) => Reaction | null,
  ): Promise<LikeResult> {
    await ctx.me(actorId)
    const epoch = ctx.session.epoch()
    const join = (channel: Channel) => {
      channel.desired = wish(channel.desired)
      if (channel.ready) show(actorId, postId, channel)
      return outcome(postId, channel.desired)
    }
    const open = live(postId)
    if (open) return join(open)
    const known = queryClient.getQueryData<Reaction | null>(keys.hasLiked(postId))
    const was = known !== undefined ? known : await fetchReaction(postId)
    // The person changed during the read above: it is not theirs to act on.
    if (epoch !== ctx.session.epoch()) return outcome(postId, was)
    // A tap during the read above made its own channel: join it.
    const raced = live(postId)
    if (raced) return join(raced)
    const channel: Channel = { epoch, confirmed: was, desired: wish(was), shown: was, ready: false }
    channels.set(postId, channel)
    const over = () => epoch !== ctx.session.epoch()
    const key = `like:${postId}`
    let last: LikeResult | undefined
    try {
      ctx.touch(key)
      // A read already on its way must not overwrite the optimistic values. First loads are left alone.
      await Promise.all(
        [keys.hasLiked(postId), keys.post(postId), keys.feeds, keys.userPostsAll, keys.feedHeads].map((queryKey) =>
          queryClient.cancelQueries({ queryKey, predicate: (query) => query.state.data !== undefined }),
        ),
      )
      if (over()) return outcome(postId, channel.confirmed)
      channel.ready = true
      show(actorId, postId, channel)
      // The last wish wins: send again until the server agrees with what the person wants now.
      while (channel.desired !== channel.confirmed) {
        // After a sign-out or a switch the cookie belongs to someone else: no more requests (checked before every send).
        if (over()) return last ?? outcome(postId, channel.confirmed)
        const sent = channel.desired
        const answer = sent
          ? await ctx.call('PUT', DATA_ROUTES.postLike(postId), wire.likeResult, { reaction: sent })
          : await ctx.call('DELETE', DATA_ROUTES.postLike(postId), wire.likeResult)
        last = answer
        // After a sign-out or a switch the cache belongs to someone else: no writes.
        if (over()) return answer
        ctx.touch(key)
        channel.confirmed = reactionOf(answer)
        // The server did something else than it was asked and the person has not asked again: it wins (and no loop).
        if (channel.desired === sent && channel.confirmed !== sent) {
          channel.desired = channel.confirmed
          channel.shown = channel.confirmed
        }
        // The server's count is for its own state; a tap since then is one more or one less.
        const ahead = weight(channel.shown) - weight(channel.confirmed)
        queryClient.setQueryData(keys.hasLiked(postId), channel.shown)
        // A removal does not say which circles are left (only an answer to a PUT does), unless nobody is.
        patchPost(queryClient, postId, (post) => {
          const counted = { ...post, likeCount: answer.likeCount + ahead }
          return answer.liked || answer.likeCount === 0 ? withTopReactions(counted, answer.topReactions) : counted
        })
      }
      ctx.invalidate(keys.post(postId), keys.likers(postId), keys.latestLiker(postId))
      // The circles of a post that lost a reaction are the server's to say: the lists read them at their next view.
      if (last && !last.liked) {
        void queryClient.invalidateQueries({ queryKey: keys.feeds, refetchType: 'none' })
        void queryClient.invalidateQueries({ queryKey: keys.userPostsAll, refetchType: 'none' })
      }
      return last ?? outcome(postId, channel.confirmed)
    } catch (error) {
      // After a sign-out or a 401 the cache is already empty; there is nothing to roll back into.
      if (!over()) {
        const back = weight(channel.confirmed) - weight(channel.shown)
        queryClient.setQueryData(keys.hasLiked(postId), channel.confirmed)
        if (back !== 0) patchPost(queryClient, postId, (post) => ({ ...post, likeCount: post.likeCount + back }))
        if (channel.liker && channel.confirmed) queryClient.setQueryData(keys.latestLiker(postId), channel.liker)
      }
      throw error
    } finally {
      if (channels.get(postId) === channel) channels.delete(postId)
    }
  }

  return {
    toggle: (actorId, postId) => change(actorId, postId, nextAfterTap),
    react: (actorId, postId, reaction) => change(actorId, postId, () => reaction),
    async hasLiked(userId, postId) {
      await ctx.me(userId)
      return (await fetchReaction(postId)) !== null
    },
    async myReaction(userId, postId) {
      await ctx.me(userId)
      return fetchReaction(postId)
    },
    likers: (postId) => ctx.call('GET', DATA_ROUTES.postLikers(postId), wire.likers),
  }
}
