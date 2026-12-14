// The ChatRepo the app holds before the chat code is loaded (SPEC §10.2). The repository itself (chat.ts) with the send queue and
// the message wire schemas (chat-wire.ts; the presence repository still imports `user` from it and that stays eager) is about
// 2 KB gzip that the feed route does not need to start, so the first call that needs it loads it (the provider also fetches the
// chunk when the browser is idle after sign-in). The synchronous members answer without it: until it is loaded no send was ever
// made, so `pendingSends` is empty and `typing` has no queue to ask.
import { onlineManager } from '@tanstack/react-query'
import { DataError } from '@shared/domain/errors.ts'
import type { ChatRepo, PendingSend } from '../repos'
import { realtimeOf } from '../realtime-cache'
import type { HttpContext } from './context'

type Deps = Parameters<typeof import('./chat').createChat>[1]

const NONE: readonly PendingSend[] = []

/** `importChat`: tests give their own loader; the app's is the dynamic import. */
export function createLazyChat(
  ctx: HttpContext,
  deps: Deps,
  importChat: () => Promise<typeof import('./chat')> = () => import('./chat'),
): ChatRepo {
  let repo: ChatRepo | undefined
  let loading: Promise<ChatRepo> | undefined
  /** Listeners added before the load: each holds its subscription to the real queue once there is one. */
  const early = new Map<() => void, (() => void) | undefined>()

  const load = (): Promise<ChatRepo> => {
    loading ??= importChat().then(
      (module) => {
        repo = module.createChat(ctx, deps)
        for (const fn of early.keys()) early.set(fn, repo.onPendingChange(fn))
        return repo
      },
      (error: unknown) => {
        loading = undefined // a failed chunk fetch is tried again by the next call
        // What the person can do about it: offline, wait for the network; online, try again (an old file name after a deploy).
        const online = onlineManager.isOnline() && (typeof navigator === 'undefined' || navigator.onLine !== false)
        throw new DataError(online ? 'server' : 'offline', error instanceof Error ? error.message : undefined)
      },
    )
    return loading
  }
  const lazy =
    <A extends unknown[], R>(call: (chat: ChatRepo) => (...args: A) => Promise<R>) =>
    (...args: A): Promise<R> =>
      load().then((chat) => call(chat)(...args))

  return {
    list: lazy((c) => c.list),
    unreadCount: lazy((c) => c.unreadCount),
    get: lazy((c) => c.get),
    directWith: lazy((c) => c.directWith),
    messages: lazy((c) => c.messages),
    send: lazy((c) => c.send),
    edit: lazy((c) => c.edit),
    remove: lazy((c) => c.remove),
    markRead: lazy((c) => c.markRead),
    createGroup: lazy((c) => c.createGroup),
    rename: lazy((c) => c.rename),
    addMember: lazy((c) => c.addMember),
    removeMember: lazy((c) => c.removeMember),
    mute: lazy((c) => c.mute),
    retry: lazy((c) => c.retry),
    typing: (conversationId) => realtimeOf(ctx.queryClient)?.sendTyping(conversationId),
    pendingSends: () => repo?.pendingSends() ?? NONE,
    onPendingChange(fn) {
      if (repo) return repo.onPendingChange(fn)
      early.set(fn, undefined)
      return () => {
        early.get(fn)?.()
        early.delete(fn)
      }
    },
    // Nothing is waiting before the first send, which loads the repository.
    discard: (clientId) => repo?.discard(clientId),
  }
}
