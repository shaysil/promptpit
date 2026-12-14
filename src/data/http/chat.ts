// Conversations and messages over /api/data/conversations and /api/data/messages (RC-spec "Client", PLAN RC.12). Reads are plain;
// a send goes through the queue (chat-queue.ts), which waits for the network and posts again with the same `clientId`. Every other
// change is refused offline (the usual `offline`) and refreshes what it touched.
import { CHAT_ROUTES, type ConversationWire, type MessageWire } from '@shared/chat-api.ts'
import { DataError } from '@shared/domain/errors.ts'
import { newId } from '@shared/domain/ids.ts'
import type { ChatRepo, DraftsRepo, PendingSend, SendResult } from '../repos'
import { mergeMessages, realtimeOf, type MessagesCache } from '../realtime-cache'
import { createChatQueue } from './chat-queue'
import * as wire from './chat-wire'
import type { HttpContext } from './context'
import { keys } from './keys'
import * as plain from './wire'

/** What a send posts: the stored parts only (the images are just their ids). */
function bodyOf(send: PendingSend): Record<string, unknown> {
  const { clientId, body, code, images, sharedPostId } = send.input
  return {
    clientId,
    ...('userId' in send.target ? { userId: send.target.userId } : {}),
    ...(body !== undefined ? { body } : {}),
    ...(code ? { code } : {}),
    ...(images?.length ? { images: images.map((image) => ({ mediaId: image.mediaId })) } : {}),
    ...(sharedPostId ? { sharedPostId } : {}),
  }
}

export function createChat(ctx: HttpContext, deps: { drafts: DraftsRepo; now?: () => number }): ChatRepo {
  const { queryClient } = ctx

  /** A conversation changed (members, name, mute): what shows it is read again. */
  const changed = (conversationId: string) => ctx.invalidate(keys.conversations, keys.messages(conversationId), keys.chatUnread)

  /** A direct thread had its draft under `to:<userId>` until the conversation existed: it follows the conversation. */
  async function moveDraft(send: PendingSend, conversationId: string) {
    if (!('userId' in send.target)) return
    const from = `to:${send.target.userId}`
    const draft = await deps.drafts.getChat(send.authorId, from)
    if (!draft) return
    // Both threads may have a draft: the one written last wins.
    const there = await deps.drafts.getChat(send.authorId, conversationId)
    if (!there || there.savedAt < draft.savedAt) await deps.drafts.saveChat(send.authorId, conversationId, draft)
    await deps.drafts.clearChat(send.authorId, from)
  }

  /**
   * The server has the message. While the socket is open the thread's cache takes it in (the socket keeps that cache whole, and a
   * catch-up cursor never skips one); otherwise the thread is read again, because a message put in beside gaps would hide them.
   */
  async function delivered(send: PendingSend, { conversationId, message }: SendResult) {
    const key = keys.messages(conversationId)
    const cache = queryClient.getQueryData<MessagesCache>(key)
    const work: Promise<unknown>[] = []
    if (cache) {
      if (realtimeOf(queryClient)?.state() === 'open') {
        queryClient.setQueryData<MessagesCache>(key, { ...cache, items: mergeMessages(cache.items, [message]) })
      } else {
        work.push(queryClient.invalidateQueries({ queryKey: key }))
      }
    }
    work.push(queryClient.invalidateQueries({ queryKey: keys.conversationList }))
    work.push(queryClient.invalidateQueries({ queryKey: keys.conversation(conversationId) }))
    if ('userId' in send.target) {
      // The sends still waiting for this friend belong to the conversation that now exists.
      queue.retarget(send.target.userId, send.authorId, conversationId)
      work.push(queryClient.invalidateQueries({ queryKey: keys.directWith(send.target.userId) }))
      work.push(moveDraft(send, conversationId))
    }
    await Promise.allSettled(work)
  }

  const queue = createChatQueue({
    async attempt(send) {
      // The person changed since this was written (the epoch moves before anything is told): their cookie is not this send's.
      if (send.epoch !== ctx.session.epoch()) throw new DataError('unauthenticated')
      if ('userId' in send.target) return ctx.call('POST', CHAT_ROUTES.directMessages(), wire.sendResult, bodyOf(send))
      const { conversationId } = send.target
      const message = await ctx.call('POST', CHAT_ROUTES.messages(conversationId), wire.message, bodyOf(send))
      return { conversationId, message }
    },
    delivered,
    realtime: () => realtimeOf(queryClient),
    ...(deps.now ? { now: deps.now } : {}),
  })

  // Another person signed in (or nobody): messages written for the one before are not posted for the next.
  let epoch = ctx.session.epoch()
  ctx.session.subscribe(() => {
    if (ctx.session.epoch() === epoch) return
    epoch = ctx.session.epoch()
    queue.clear()
  })

  const replaceMessage = (message: MessageWire) =>
    queryClient.setQueryData<MessagesCache>(
      keys.messages(message.conversationId),
      (cache) => cache && { ...cache, items: cache.items.map((m) => (m.id === message.id ? message : m)) },
    )

  /** A group's new state is the cache of that conversation. */
  const group = (conversation: ConversationWire): ConversationWire => {
    queryClient.setQueryData(keys.conversation(conversation.id), conversation)
    changed(conversation.id)
    return conversation
  }

  return {
    async list(cursor) {
      const page = await ctx.call('GET', CHAT_ROUTES.conversations(cursor), wire.conversationPage)
      return { items: page.items, ...(page.nextCursor ? { nextCursor: page.nextCursor } : {}) }
    },
    async unreadCount() {
      return (await ctx.call('GET', CHAT_ROUTES.unread(), wire.unreadConversations)).count
    },
    get: (conversationId) => ctx.call('GET', CHAT_ROUTES.conversation(conversationId), wire.conversation),
    directWith: (userId) => ctx.call('GET', CHAT_ROUTES.direct(userId), wire.directConversation),
    messages: (conversationId, page = {}) => ctx.call('GET', CHAT_ROUTES.messages(conversationId, page), wire.messagePage),

    async send(target, input) {
      const info = await ctx.session.known()
      if (!info) throw new DataError('unauthenticated')
      const clientId = input.clientId ?? newId()
      return queue.send({ clientId, authorId: info.user.id, epoch: ctx.session.epoch(), target, input: { ...input, clientId } })
    },
    async edit(messageId, patch) {
      const message = await ctx.call('PATCH', CHAT_ROUTES.message(messageId), wire.message, patch)
      replaceMessage(message)
      ctx.invalidate(keys.conversationList)
      return message
    },
    async remove(messageId) {
      await ctx.call('DELETE', CHAT_ROUTES.message(messageId), plain.nothing)
      // The server does not say which thread; every cached one is read again if it is on screen.
      ctx.invalidate(keys.messagesAll, keys.conversations, keys.chatUnread)
    },
    async markRead(conversationId, messageId) {
      await ctx.call('PUT', CHAT_ROUTES.read(conversationId), plain.nothing, { messageId })
      ctx.invalidate(keys.conversationList, keys.conversation(conversationId), keys.chatUnread)
    },
    async createGroup(name, memberIds) {
      const conversation = await ctx.call('POST', CHAT_ROUTES.conversations(), wire.conversation, { name, memberIds })
      return group(conversation)
    },
    async rename(conversationId, name) {
      return group(await ctx.call('PATCH', CHAT_ROUTES.conversation(conversationId), wire.conversation, { name }))
    },
    async addMember(conversationId, userId) {
      return group(await ctx.call('POST', CHAT_ROUTES.members(conversationId), wire.conversation, { userId }))
    },
    async removeMember(conversationId, userId) {
      await ctx.call('DELETE', CHAT_ROUTES.member(conversationId, userId), plain.nothing)
      changed(conversationId)
    },
    async mute(conversationId, on) {
      await ctx.call(on ? 'PUT' : 'DELETE', CHAT_ROUTES.mute(conversationId), plain.nothing)
      ctx.invalidate(keys.conversations, keys.chatUnread)
    },
    typing: (conversationId) => realtimeOf(queryClient)?.sendTyping(conversationId),

    pendingSends: queue.list,
    onPendingChange: queue.subscribe,
    retry: queue.retry,
    discard: queue.discard,
  }
}
