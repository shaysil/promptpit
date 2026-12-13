// Conversation and message routes (RC-spec "HTTP routes", PLAN RC.6). The acting person is the session's, never the input's.
// `/conversations/unread` and `/conversations/direct` are registered before `/conversations/:id` (and the direct first send
// before `/conversations/:id/messages`), because the router takes the first path that matches. Server-only.
import {
  conversationsQuerySchema,
  directMessageSchema,
  directQuerySchema,
  editMessageSchema,
  messagesQuerySchema,
  readSchema,
  sendMessageSchema,
} from '../../../shared/chat-api.ts'
import { requireMember } from '../../_auth/session.ts'
import { json, parseBody, parseQuery } from '../../_lib/http.ts'
import { createChatServer } from '../repos/chat.ts'
import type { Route } from '../router.ts'
import type { RouteDeps } from './deps.ts'

export function chatRoutes(deps: RouteDeps): Route[] {
  const now = () => deps.now?.() ?? new Date()
  const member = (request: Request) => requireMember(request, deps.db(), deps.auth(), now())
  const chat = () => createChatServer(deps.db(), { ...(deps.now ? { now: deps.now } : {}), ...(deps.hub ? { hub: deps.hub } : {}) })

  return [
    {
      method: 'GET',
      path: '/conversations',
      async handler({ request }) {
        const me = await member(request)
        const { cursor } = parseQuery(request, conversationsQuerySchema)
        return json(await chat().list(me, cursor))
      },
    },
    {
      method: 'GET',
      path: '/conversations/unread',
      async handler({ request }) {
        const me = await member(request)
        return json(await chat().unreadCount(me))
      },
    },
    {
      method: 'GET',
      path: '/conversations/direct',
      async handler({ request }) {
        const me = await member(request)
        const { userId } = parseQuery(request, directQuerySchema)
        return json(await chat().direct(me, userId))
      },
    },
    {
      method: 'POST',
      path: '/conversations/direct/messages',
      async handler({ request }) {
        const me = await member(request)
        const input = await parseBody(request, directMessageSchema)
        return json(await chat().sendDirect(me, input))
      },
    },
    {
      method: 'GET',
      path: '/conversations/:id',
      async handler({ request, params }) {
        const me = await member(request)
        return json(await chat().get(me, params.id!))
      },
    },
    {
      method: 'GET',
      path: '/conversations/:id/messages',
      async handler({ request, params }) {
        const me = await member(request)
        const q = parseQuery(request, messagesQuerySchema)
        return json(await chat().messages(me, params.id!, q))
      },
    },
    {
      method: 'POST',
      path: '/conversations/:id/messages',
      async handler({ request, params }) {
        const me = await member(request)
        const input = await parseBody(request, sendMessageSchema)
        return json(await chat().send(me, params.id!, input))
      },
    },
    {
      method: 'PUT',
      path: '/conversations/:id/read',
      async handler({ request, params }) {
        const me = await member(request)
        const { messageId } = await parseBody(request, readSchema)
        await chat().markRead(me, params.id!, messageId)
        return json(null, { status: 204 })
      },
    },
    {
      method: 'PATCH',
      path: '/messages/:id',
      async handler({ request, params }) {
        const me = await member(request)
        const input = await parseBody(request, editMessageSchema)
        return json(await chat().edit(me, params.id!, input))
      },
    },
    {
      method: 'DELETE',
      path: '/messages/:id',
      async handler({ request, params }) {
        const me = await member(request)
        await chat().remove(me, params.id!)
        return json(null, { status: 204 })
      },
    },
    {
      method: 'GET',
      path: '/presence',
      async handler({ request }) {
        const me = await member(request)
        return json(await chat().presence(me))
      },
    },
  ]
}
