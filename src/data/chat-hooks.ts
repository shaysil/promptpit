// The chat read hooks (RC-spec "Client", PLAN RC.12). Only the lazy chat screens import this file, directly (never through the `@/data`
// barrel), so the feed entry does not carry them (SPEC §10.2). What the shell needs stays in ./hooks.ts: `useChatUnread`,
// `usePendingSends`, `useOnlineFriends`, `useIsOnline`.
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useMemo, useRef, useState } from 'react'
import type { ConversationRowWire, ConversationWire, MessageWire, PrivacyPrefs } from '@shared/chat-api.ts'
import { mergeNewest, prependOlder } from './http/chat-cache'
import { keys } from './http/keys'
import { useOnline } from './online'
import { useData } from './provider'
import { usePendingSends } from './hooks'
import { READ, behindSession, poll, toState, useLive, useRead, useSession, type DataState } from './read'
import type { MessagesCache } from './realtime-cache'
import type { PendingSend } from './repos'

// --- Chat (RC-spec "Client", PLAN RC.12). Live events patch these caches (src/data/realtime.ts); while the socket is down they poll. ---

export interface ConversationsState extends DataState<ConversationRowWire[]> {
  hasMore: boolean
  loadMore(): void
  loadingMore: boolean
  /** The next page failed; `loadMore` tries it again. */
  loadMoreError: boolean
}

/** The person's conversations, newest activity first, 20 a page. */
export function useConversations(): ConversationsState {
  const data = useData()
  const online = useOnline()
  const session = useSession()
  const live = useLive()
  const me = session.data?.user.id
  const query = useInfiniteQuery({
    ...READ,
    ...poll(live),
    queryKey: keys.conversationList,
    queryFn: ({ pageParam }) => data.chat.list(pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor,
    enabled: me !== undefined,
  })
  // A refresh can move a conversation across a page boundary, so ids are kept once.
  const items = query.data && [...new Map(query.data.pages.flatMap((p) => p.items).map((c) => [c.id, c])).values()]
  const state = behindSession(session, toState({ data: items, error: query.error, refetch: query.refetch }, online))
  const ready = state.status === 'ready'
  return {
    ...state,
    hasMore: ready && query.hasNextPage,
    loadingMore: query.isFetchingNextPage,
    loadMoreError: ready && query.isFetchNextPageError && !query.isFetchingNextPage,
    loadMore: () => {
      if (ready && query.hasNextPage && !query.isFetchingNextPage) void query.fetchNextPage()
    },
  }
}

/** One conversation with its members. `undefined` waits, with no request; one the person cannot see is an `error` with `not_found`. */
export function useConversation(conversationId: string | undefined): DataState<ConversationWire> {
  const data = useData()
  return useRead(keys.conversation(conversationId ?? ''), () => data.chat.get(conversationId!), { enabled: conversationId !== undefined })
}

/** The direct conversation with a friend: `data: null` when there is none yet (the first send creates it). */
export function useDirectWith(userId: string | undefined): DataState<ConversationWire | null> {
  const data = useData()
  return useRead(keys.directWith(userId ?? ''), () => data.chat.directWith(userId!), { enabled: userId !== undefined })
}

/** A message in a thread: one the server stored, or a send still waiting (`pending`), which has no stored id yet (`id` is its `clientId`). */
export type ThreadMessage = MessageWire & {
  pending?: 'sending' | 'failed'
  /** A queued send that shares a post: the card shows when the server has the message, so the UI may show a placeholder. */
  pendingSharedPostId?: string
}

/** A queued send as a message for the thread. */
export function pendingAsMessage(send: PendingSend): ThreadMessage {
  const { clientId, body, code, images, sharedPostId } = send.input
  return {
    id: clientId,
    conversationId: 'conversationId' in send.target ? send.target.conversationId : '',
    authorId: send.authorId,
    clientId,
    ...(body ? { body } : {}),
    ...(code ? { code } : {}),
    images: images ?? [],
    createdAt: new Date(send.firstAt).toISOString(),
    pending: send.status,
    ...(sharedPostId ? { pendingSharedPostId: sharedPostId } : {}),
  }
}

export interface MessagesState extends DataState<ThreadMessage[]> {
  /** Older messages remain. */
  hasMore: boolean
  loadOlder(): void
  loadingOlder: boolean
  loadOlderError: boolean
  /** This thread's queued sends, also while the thread itself cannot be read (offline). */
  pending: ThreadMessage[]
}

/**
 * A conversation's messages, oldest first: the newest page, older ones through `loadOlder`, and then this thread's queued
 * sends (merged by `clientId`: once the server has a message it replaces its queued copy). Live events and polling keep it
 * current; a thread read again keeps the older pages already loaded and whatever arrived while it was read. A direct thread
 * with no conversation yet passes `withUser` (the other person), so its first message shows as sending; the conversation id
 * can then be undefined. Offline the cached messages stay in `data`, with the queued sends after them.
 */
export function useMessages(conversationId: string | undefined, opts: { withUser?: string } = {}): MessagesState {
  const data = useData()
  const queryClient = useQueryClient()
  const online = useOnline()
  const session = useSession()
  const live = useLive()
  const queued = usePendingSends()
  const me = session.data?.user.id
  const key = keys.messages(conversationId ?? '')
  const query = useQuery({
    ...READ,
    ...poll(live),
    queryKey: key,
    queryFn: async () => {
      const fresh = await data.chat.messages(conversationId!)
      // Read now, not before the request: what a live event or a send put in meanwhile must survive.
      return mergeNewest(queryClient.getQueryData<MessagesCache>(key), fresh)
    },
    enabled: me !== undefined && conversationId !== undefined,
  })

  const [older, setOlder] = useState<'idle' | 'loading' | 'error'>('idle')
  const reading = useRef(false)
  const loadOlder = useCallback(() => {
    const cache = queryClient.getQueryData<MessagesCache>(key)
    const first = cache?.items[0]
    if (conversationId === undefined || !cache?.hasMore || !first || reading.current) return
    reading.current = true
    setOlder('loading')
    data.chat
      .messages(conversationId, { before: first.id })
      .then((page) => {
        queryClient.setQueryData<MessagesCache>(key, (current) => current && prependOlder(current, page))
        setOlder('idle')
      })
      .catch(() => setOlder('error'))
      .finally(() => {
        reading.current = false
      })
  }, [data, queryClient, key, conversationId])

  const withUser = opts.withUser
  const pending = useMemo(
    () =>
      queued
        .filter((p) =>
          'conversationId' in p.target
            ? conversationId !== undefined && p.target.conversationId === conversationId
            : withUser !== undefined && p.target.userId === withUser,
        )
        .map(pendingAsMessage),
    [queued, conversationId, withUser],
  )
  const items = useMemo(() => {
    if (!query.data) return undefined
    const stored = new Set(query.data.items.map((m) => m.clientId))
    return [...query.data.items, ...pending.filter((m) => !stored.has(m.clientId))]
  }, [query.data, pending])

  const base = behindSession(session, toState({ data: items, error: query.error, refetch: query.refetch }, online))
  // The one exception to "offline gives no data" (RC-spec §8): the thread stays, with its "Sending…" messages.
  const state = base.status === 'offline' && items ? { ...base, data: items } : base
  const ready = state.status === 'ready'
  return {
    ...state,
    hasMore: ready && (query.data?.hasMore ?? false),
    loadOlder,
    loadingOlder: older === 'loading',
    loadOlderError: older === 'error',
    pending,
  }
}

/** The ids of the people typing in a conversation, from live events only (this query is never fetched). */
export function useTyping(conversationId: string | undefined): string[] {
  return useQuery<string[]>({
    queryKey: keys.typing(conversationId ?? ''),
    queryFn: () => [],
    initialData: [],
    staleTime: Infinity,
    enabled: false,
  }).data
}

/** "Show when I'm online". */
export function usePrivacy(): DataState<PrivacyPrefs> {
  const data = useData()
  return useRead(keys.privacy, () => data.presence.getPrivacy())
}
