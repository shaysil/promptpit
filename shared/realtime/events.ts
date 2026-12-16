// The live frames (RC-spec "Server to client events", PLAN RC.4): zod schemas on the discriminator `t`, shared by the hub
// (api/, server/) and the client (src/data/realtime.ts). Who receives which event is `audienceFor` in
// ../rules/realtime.ts; every `ServerEvent` is accepted there (a type-level test in events.test.ts).
import { z } from 'zod'
import { messageWireSchema } from '../chat-api.ts'
import { reactionSchema } from '../domain/schemas.ts'

const id = z.string().min(1).max(128)
const count = z.number().int().min(0)

// Server events are lenient (plain objects): a newer server may add a field and an older client must keep working.
// Client frames are strict: the server reads them from anyone who can open the link.

/** The events the server sends. `alert.changed` names no person: the publisher passes the recipient (`Publisher.publish`). */
export const serverEventSchema = z.discriminatedUnion('t', [
  /** Also sent to the author, so their other tabs get it; the client dedupes by `clientId` and `id`. */
  z.object({ t: z.literal('message.new'), message: messageWireSchema }),
  z.object({ t: z.literal('message.edited'), message: messageWireSchema }),
  z.object({ t: z.literal('message.deleted'), conversationId: id, id }),
  /** Members, name, or the caller's mute or read state changed: the client refetches that conversation. */
  z.object({ t: z.literal('conversation.changed'), conversationId: id }),
  z.object({ t: z.literal('read'), conversationId: id, userId: id, messageId: id }),
  z.object({ t: z.literal('typing'), conversationId: id, userId: id }),
  z.object({ t: z.literal('presence'), userId: id, online: z.boolean() }),
  /** The unread alert count of the recipient; also the hint to refetch the list. */
  z.object({ t: z.literal('alert.changed'), unread: count }),
  z.object({ t: z.literal('feed.posted'), authorId: id }),
  /** Goes to everyone; a client ignores posts it does not hold and its own `actorId`. */
  z.object({
    t: z.literal('post.counts'),
    postId: id,
    likeCount: count,
    commentCount: count,
    actorId: id,
    /** The post's top reactions (at most 3, UX-spec §9.1); absent means no non-`like` reaction. */
    reactions: z.array(reactionSchema).max(3).optional(),
  }),
  z.object({ t: z.literal('comment.changed'), postId: id, actorId: id }),
  /** A listing's save count, rating, reviews, used count or market state changed (MK.6). Names no person; goes to everyone except the actor (`Publisher.publish` takes the actor to skip). */
  z.object({ t: z.literal('listing.changed'), postId: id }),
  /** The answer to a client `ping`, sent on that one socket. */
  z.object({ t: z.literal('pong') }),
])
export type ServerEvent = z.infer<typeof serverEventSchema>

/** What a client may send: a typing signal (throttled and checked against membership by the server) and a liveness ping. */
export const clientFrameSchema = z.discriminatedUnion('t', [
  z.strictObject({ t: z.literal('typing'), conversationId: id }),
  z.strictObject({ t: z.literal('ping') }),
])
export type ClientFrame = z.infer<typeof clientFrameSchema>
