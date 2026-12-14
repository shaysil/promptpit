// What the chat code needs from the live socket without loading the socket (SPEC §10.2): the registry of the running socket of
// a query client, the shape of a cached message page, and how a message joins one. The socket itself (realtime.ts) loads
// after sign-in.
import type { QueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { messageWireSchema, type MessageWire } from '@shared/chat-api.ts'
import type { Realtime } from './realtime'

/** `ws://` or `wss://` for the page's own origin and `/api/ws`. */
export function socketUrl(location: Pick<Location, 'protocol' | 'host'>): string {
  return `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/api/ws`
}

/** One socket per query client, for the data layer's own use (`chat.typing`); components never reach it. */
export const registry = new WeakMap<QueryClient, Realtime>()
export const realtimeOf = (queryClient: QueryClient): Realtime | undefined => registry.get(queryClient)

export const messagePageSchema = z.object({ items: z.array(messageWireSchema), hasMore: z.boolean() })
export type MessagesCache = z.infer<typeof messagePageSchema>

/**
 * The messages of one conversation as cached under `keys.messages(id)`: oldest first, `hasMore` = older ones remain.
 * Puts `incoming` in by `id` or `clientId` (a repeat or an echo of our own send replaces, never doubles) and keeps the order.
 */
export function mergeMessages(items: readonly MessageWire[], incoming: readonly MessageWire[]): MessageWire[] {
  const out = [...items]
  for (const message of incoming) {
    const at = out.findIndex((m) => m.id === message.id || (m.clientId !== '' && m.clientId === message.clientId))
    if (at >= 0) {
      out[at] = message
      continue
    }
    let i = out.length
    while (i > 0 && out[i - 1]!.id > message.id) i--
    out.splice(i, 0, message)
  }
  return out
}

