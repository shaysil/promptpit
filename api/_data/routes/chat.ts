// Conversation, group and message routes (RC-spec "HTTP routes", PLAN RC.6, RC.7). The acting person is the session's, never the input's.
// `/conversations/unread` and `/conversations/direct` are registered before `/conversations/:id` (and the direct first send
// before `/conversations/:id/messages`), because the router takes the first path that matches. Server-only.
import {
  addMemberSchema,
  conversationsQuerySchema,
  directMessageSchema,
  directQuerySchema,
  editMessageSchema,
  messagesQuerySchema,
  newGroupSchema,
  readSchema,
  renameSchema,
  sendMessageSchema,
} from '../../../shared/chat-api.ts'
import { requireMember } from '../../_auth/session.ts'
import { json, parseBody, parseQuery } from '../../_lib/http.ts'
import { createChatServer } from '../repos/chat.ts'
import { createGroupsServer } from '../repos/chat-groups.ts'
import type { Route } from '../router.ts'
import { blobStoreOf } from './blobs.ts'
import type { RouteDeps } from './deps.ts'

export function chatRoutes(deps: RouteDeps): Route[] {
  const now = () => deps.now?.() ?? new Date()
  const member = (request: Request) => requireMember(request, deps.db(), deps.auth(), now())
  const chat = () =>
    createChatServer(deps.db(), { ...(deps.now ? { now: deps.now } : {}), ...(deps.hub ? { hub: deps.hub } : {}), blobs: blobStoreOf(deps) })
  const groups = () =>
    createGroupsServer(deps.db(), { ...(deps.now ? { now: deps.now } : {}), ...(deps.hub ? { hub: deps.hub } : {}), blobs: blobStoreOf(deps) })
  const done = () => json(null, { status: 204 })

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
      method: 'POST',
      path: '/conversations',
      async handler({ request }) {
        const me = await member(request)
        const input = await parseBody(request, newGroupSchema)
        return json(await groups().create(me, input), { status: 201 })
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
      method: 'PATCH',
      path: '/conversations/:id',
      async handler({ request, params }) {
        const me = await member(request)
        const { name } = await parseBody(request, renameSchema)
        return json(await groups().rename(me, params.id!, name))
      },
    },
    {
      method: 'POST',
      path: '/conversations/:id/members',
      async handler({ request, params }) {
        const me = await member(request)
        const { userId } = await parseBody(request, addMemberSchema)
        return json(await groups().addMember(me, params.id!, userId))
      },
    },
    {
      method: 'DELETE',
      path: '/conversations/:id/members/:userId',
      async handler({ request, params }) {
        const me = await member(request)
        await groups().removeMember(me, params.id!, params.userId!)
        return done()
      },
    },
    {
      method: 'PUT',
      path: '/conversations/:id/mute',
      async handler({ request, params }) {
        const me = await member(request)
        await groups().setMuted(me, params.id!, true)
        return done()
      },
    },
    {
      method: 'DELETE',
      path: '/conversations/:id/mute',
      async handler({ request, params }) {
        const me = await member(request)
        await groups().setMuted(me, params.id!, false)
        return done()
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
        return done()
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
        return done()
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
