// Read hooks over the repositories (SPEC §8.3, PLAN M2.10). Changes go through useData(); they invalidate these.
// Offline, every hook gives `status: 'offline'` and no data, never stale data (SPEC §6.13). The one exception is the
// list of sign-in providers, which is not app data (see useSocialProviders).
import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
  type QueryKey,
  type UseQueryResult,
} from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { lastSignedInId } from './session-hint'
import { markFirstContent } from '@/lib/first-content'
import {
  EmbedCheckSchema,
  LinkPreviewSchema,
  ReadmeSchema,
  RepoFileSchema,
  RepoInfoSchema,
  RepoTreeSchema,
  type EmbedCheck,
  type LinkPreviewResponse,
  type Readme,
  type RepoFile,
  type RepoInfo,
  type RepoTree,
} from '@shared/api.ts'
import type { ConversationRowWire, ConversationWire, MessageWire, PrivacyPrefs } from '@shared/chat-api.ts'
import {
  FEED_PAGE_SIZE,
  type AccountSummary,
  type IncomingRequest,
  type LikersWire,
  type MediaCohortWire,
  type MediaUsageWire,
  type NotificationWire,
  type PostCounts,
  type SessionInfo,
  DATA_ROUTES,
} from '@shared/data-api.ts'
import type { SocialProvider } from '@shared/domain/social.ts'
import type { ListingInput, ListingUseVia, Reaction, Stars } from '@shared/domain/types.ts'
import type { ListingWire, MarketCardWire, MarketQuery, RatingResult, RatingWire, SaveResult, TagSuggestion } from '@shared/market-api.ts'
import { liveTiles, type LiveTileEntry } from '@shared/rules/feed.ts'
import { ApiClientError, getJson } from './api-client'
import { DataError } from './errors'
import { mergeNewest, prependOlder } from './http/chat-cache'
import { STALE_MS, keys } from './http/keys'
import { LIMITS } from './limits'
import { useOnline } from './online'
import { useData, useRealtime } from './provider'
import type { ConnectionState } from './realtime'
import type { MessagesCache } from './realtime-cache'
import type { PendingSend } from './repos'
import type { AlertPrefs, Comment, FeedFilter, FeedPage, FeedTab, FriendState, Post, User } from './types'

export { useOnline }

export interface DataState<T> {
  data: T | undefined
  status: 'loading' | 'ready' | 'offline' | 'error'
  error?: DataError
  refetch(): void
}
export interface PagedState extends DataState<Post[]> {
  hasMore: boolean
  loadMore(): void
  loadingMore: boolean
  /** The next page failed; `loadMore` tries it again. */
  loadMoreError: boolean
}

export const POLL_MS = 30_000

/** Reads retry once on `server` errors (timeouts included), never on 4xx. */
const retry = (failures: number, error: Error) =>
  failures < 1 && error instanceof DataError && error.code === 'server'

const READ = { retry, staleTime: STALE_MS, refetchOnWindowFocus: true } as const
/** Polling is the fallback of the live socket: off while it is open, on again within one interval when it drops. */
export const poll = (live: boolean) => ({ refetchInterval: live ? false : POLL_MS, refetchIntervalInBackground: false }) as const

const NO_SOCKET = { subscribe: () => () => {}, state: (): ConnectionState => 'closed' }

/** The state of this tab's live socket (`closed` when signed out). */
export function useConnectionState(): ConnectionState {
  const realtime = useRealtime() ?? NO_SOCKET
  return useSyncExternalStore(realtime.subscribe, realtime.state)
}

/** The socket is open: live queries do not poll. */
export function useLive(): boolean {
  return useConnectionState() === 'open'
}

interface QueryLike<T> {
  data: T | undefined
  error: Error | null
  refetch(): unknown
}

function toState<T>(query: QueryLike<T>, online: boolean): DataState<T> {
  const refetch = () => void query.refetch()
  const error = query.error ? (query.error instanceof DataError ? query.error : new DataError('server')) : undefined
  if (!online || error?.code === 'offline') return { data: undefined, status: 'offline', refetch }
  // A failed background refresh keeps what is on screen; a resource that is gone does not.
  if (query.data !== undefined && error?.code !== 'not_found') return { data: query.data, status: 'ready', refetch }
  if (error) return { data: undefined, status: 'error', error, refetch }
  return { data: undefined, status: 'loading', refetch }
}

export function useSession(): DataState<SessionInfo | null> {
  const data = useData()
  const online = useOnline()
  const query = useQuery({ ...READ, queryKey: keys.session, queryFn: () => data.session.current() })
  return toState(query, online)
}

export function useCurrentUser(): User | undefined {
  return useSession().data?.user
}

/**
 * The configured sign-in providers. Not behind the session: Sign in and Create account need them.
 * Their buttons sit above a form, where arriving late would put one under a tap meant for a field. So only the first
 * try is `loading`, and after a failure nothing but `refetch` asks again. The list is the server's setup, not
 * anyone's data, so once read it stays, offline too.
 */
export function useSocialProviders(): DataState<SocialProvider[]> {
  const data = useData()
  const online = useOnline()
  const query = useQuery({
    ...READ,
    queryKey: keys.socialProviders,
    queryFn: () => data.session.socialProviders(),
    // Offline the try fails at once, rather than waiting and answering after a reconnect.
    networkMode: 'always',
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retryOnMount: false,
  })
  const refetch = () => void query.refetch()
  if (query.data !== undefined) return { data: query.data, status: 'ready', refetch }
  // Counted, because a refetch after a failure clears the error and reads as pending again.
  if (query.errorUpdateCount === 0) return { data: undefined, status: 'loading', refetch }
  if (!online) return { data: undefined, status: 'offline', refetch }
  const error = query.error instanceof DataError ? query.error : new DataError('server')
  return { data: undefined, status: 'error', error, refetch }
}

/**
 * Data hooks wait for the session and report the session's own loading, offline or error state. Signed out, they stay
 * `loading` with no data, whatever the cache holds.
 */
function behindSession<T>(session: DataState<SessionInfo | null>, state: DataState<T>): DataState<T> {
  if (session.status === 'ready' && session.data) return state
  const status = session.status === 'ready' ? 'loading' : session.status
  return { data: undefined, status, error: session.error, refetch: session.refetch }
}

function useRead<T>(
  queryKey: QueryKey,
  read: (me: string, query: { readonly signal: AbortSignal }) => Promise<T>,
  opts: { enabled?: boolean; poll?: boolean } = {},
): DataState<T> {
  const online = useOnline()
  const session = useSession()
  const live = useLive()
  const me = session.data?.user.id
  const query = useQuery({
    ...READ,
    ...(opts.poll ? poll(live) : {}),
    queryKey,
    // The context itself, not its signal: only a read that takes the signal is cancelled with its last observer.
    queryFn: (context) => read(me!, context),
    enabled: me !== undefined && (opts.enabled ?? true),
  })
  return behindSession(session, toState(query, online))
}

const found = <T>(value: T | undefined): T => {
  if (value === undefined) throw new DataError('not_found')
  return value
}

function usePages(queryKey: QueryKey, read: (me: string, before: string | undefined) => Promise<FeedPage>): PagedState {
  const online = useOnline()
  const session = useSession()
  const me = session.data?.user.id
  const query = useInfiniteQuery({
    ...READ,
    queryKey,
    queryFn: ({ pageParam }) => read(me!, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.hasMore ? (last.nextCursor ?? undefined) : undefined),
    enabled: me !== undefined,
  })
  // A refresh can move a post across a page boundary, so ids are kept once.
  const items = query.data && [...new Map(query.data.pages.flatMap((p) => p.items).map((p) => [p.id, p])).values()]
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

const olderThan = (a: Post, b: Post) => a.createdAt < b.createdAt || (a.createdAt === b.createdAt && a.id < b.id)

/** The cached pages with a freshly polled first page. Later pages and their cursors stay as they were. */
export function mergeFeedHead(data: InfiniteData<FeedPage>, head: FeedPage): InfiniteData<FeedPage> {
  const first = data.pages[0]
  const fresh = new Set(head.items.map((p) => p.id))
  // Nothing in common means more than a page arrived; `hasMore: false` means the head is the whole feed.
  if (!first || !head.hasMore || !first.items.some((p) => fresh.has(p.id))) {
    return { pages: [head], pageParams: data.pageParams.slice(0, 1) }
  }
  const last = head.items.at(-1)!
  const kept = first.items.filter((p) => !fresh.has(p.id) && olderThan(p, last))
  const merged: FeedPage = kept.length
    ? { items: [...head.items, ...kept], hasMore: first.hasMore, nextCursor: first.nextCursor }
    : head
  return { pages: [merged, ...data.pages.slice(1)], pageParams: data.pageParams }
}

/** Pages of 10. Tab and filter are independent; each pair has its own cache. Only the first page is polled. */
export function useFeed(tab: FeedTab, filter: FeedFilter): PagedState {
  const data = useData()
  const queryClient = useQueryClient()
  const state = usePages(keys.feed(tab, filter), (me, before) =>
    data.posts.feed(me, { tab, filter, limit: FEED_PAGE_SIZE, before }),
  )
  // The first page, or the reason there is none, is on screen: what waited for it may start (src/lib/first-content.ts).
  useEffect(() => {
    if (state.status !== 'loading') markFirstContent()
  }, [state.status])
  const me = useCurrentUser()?.id
  const live = useLive()
  useQuery({
    ...READ,
    ...poll(live),
    queryKey: keys.feedHead(tab, filter),
    // The first page was just loaded by the query above, so the first poll is one interval later.
    initialData: null,
    initialDataUpdatedAt: () => Date.now(),
    enabled: me !== undefined && state.status === 'ready',
    queryFn: async ({ signal }) => {
      const head = await data.posts.feed(me!, { tab, filter, limit: FEED_PAGE_SIZE })
      const key = keys.feed(tab, filter)
      const cached = queryClient.getQueryCache().find<InfiniteData<FeedPage>>({ queryKey: key, exact: true })
      if (!signal.aborted && cached?.state.fetchStatus === 'idle' && cached.state.data) {
        const merged = mergeFeedHead(cached.state.data, head)
        const { error } = cached.state
        // setQueryData would clear a failed next page, and the list would ask for it again after every poll.
        if (error && !(error instanceof DataError && error.code === 'offline')) cached.setState({ data: merged })
        else queryClient.setQueryData(key, merged)
      }
      return null
    },
  })
  return state
}

/**
 * Starts the first feed page while the session is still being read (SPEC §10.2). It runs for the member this device last
 * saw signed in (src/data/session-hint.ts), because the feed route authorizes by the cookie and the page fills the
 * same cache the feed screen reads, so the two requests go out together instead of one after the other. With no hint
 * (a first visit, a signed-out device) it does nothing. A 401 is the usual "no session" and signs out as it always does.
 */
export function usePrefetchFeed(tab: FeedTab, filter: FeedFilter): void {
  const data = useData()
  const queryClient = useQueryClient()
  useEffect(() => {
    const viewer = lastSignedInId()
    if (!viewer) return
    void queryClient.prefetchInfiniteQuery({
      queryKey: keys.feed(tab, filter),
      queryFn: ({ pageParam }) => data.posts.feed(viewer, { tab, filter, limit: FEED_PAGE_SIZE, before: pageParam }),
      initialPageParam: undefined as string | undefined,
      getNextPageParam: (last: FeedPage) => (last.hasMore ? (last.nextCursor ?? undefined) : undefined),
      staleTime: STALE_MS,
    })
  }, [data, queryClient, tab, filter])
}

const LIVE_DAYS = 7
/** A bound on one read: 500 projects in a week is far beyond a cohort. */
const LIVE_PAGES_MAX = 10

/**
 * "Live this week" (SPEC §6.3): the cohort's posts of the last 7 days whose repo has a live URL, newest first, one per
 * repo. The week can run past one page of projects, so it reads on until a page reaches back beyond it.
 */
export function useLiveThisWeek(opts: { enabled?: boolean } = {}): DataState<LiveTileEntry[]> {
  const data = useData()
  return useRead(
    keys.live,
    async (me) => {
    const now = new Date()
    const since = now.getTime() - LIVE_DAYS * 86_400_000
    const posts: Post[] = []
    let before: string | undefined
    for (let read = 0; read < LIVE_PAGES_MAX; read++) {
      const page = await data.posts.feed(me, { tab: 'everyone', filter: 'projects', limit: LIMITS.feedPageMax, before })
      posts.push(...page.items)
      const oldest = page.items.at(-1)
      if (!page.hasMore || !page.nextCursor || !oldest || Date.parse(oldest.createdAt) < since) break
      before = page.nextCursor
    }
    return liveTiles(posts, now, { days: LIVE_DAYS, max: Infinity })
    },
    { enabled: opts.enabled },
  )
}

/** `userId` undefined waits, with no request. */
export function usePostCounts(userId: string | undefined): DataState<PostCounts> {
  const data = useData()
  return useRead(keys.postCounts(userId ?? ''), () => data.posts.countsByAuthor(userId!), { enabled: userId !== undefined })
}

export function useUserPosts(userId: string): PagedState {
  const data = useData()
  return usePages(keys.userPosts(userId), (_me, before) => data.posts.byAuthor(userId, FEED_PAGE_SIZE, before))
}

/** The profile's Projects card: this person's posts with a repo, newest first. One page, 50 at most. */
export function useUserProjects(userId: string): DataState<Post[]> {
  const data = useData()
  return useRead(keys.userProjects(userId), async () =>
    (await data.posts.byAuthor(userId, LIMITS.feedPageMax, undefined, 'projects')).items,
  )
}

export function usePost(id: string): DataState<Post> {
  const data = useData()
  return useRead(keys.post(id), async () => found(await data.posts.get(id)))
}

/** The newest liker, for the likers line (SPEC §6.4.3). Feed pages and `usePost` fill it. */
export function useLatestLiker(postId: string): User | undefined {
  const data = useData()
  const queryClient = useQueryClient()
  const state = useRead<User | null>(keys.latestLiker(postId), async () => {
    await data.posts.get(postId)
    return queryClient.getQueryData<User | null>(keys.latestLiker(postId)) ?? null
  })
  return state.data ?? undefined
}

export function useUser(id: string | undefined): DataState<User> {
  const data = useData()
  return useRead(keys.user(id ?? ''), async () => found(await data.users.get(id!)), { enabled: id !== undefined })
}

/** `data: null` means there is no such person; `handle` undefined waits, with no request. */
export function useUserByHandle(handle: string | undefined): DataState<User | null> {
  const data = useData()
  return useRead(keys.userByHandle(handle ?? ''), async () => (await data.users.getByHandle(handle!)) ?? null, {
    enabled: handle !== undefined,
  })
}

export function useUsers(): DataState<User[]> {
  const data = useData()
  return useRead(keys.users, () => data.users.list())
}

export function useComments(postId: string, latest?: number): DataState<Comment[]> {
  const data = useData()
  return useRead(keys.comments(postId, latest), () =>
    data.comments.list(postId, latest === undefined ? undefined : { latest }),
  )
}

/** The person's reaction to the post: `null` for none, `undefined` while it is not known (UX-spec §9.4). */
export function useMyReaction(postId: string): Reaction | null | undefined {
  const data = useData()
  return useRead<Reaction | null>(keys.hasLiked(postId), (me) => data.likes.myReaction(me, postId)).data
}

/** Whether the person reacted in any way; `undefined` while it is not known. */
export function useHasLiked(postId: string): boolean | undefined {
  const reaction = useMyReaction(postId)
  return reaction === undefined ? undefined : reaction !== null
}

export function useLikers(postId: string): DataState<LikersWire> {
  const data = useData()
  return useRead(keys.likers(postId), () => data.likes.likers(postId))
}

export function useFriendState(otherId: string): DataState<FriendState> {
  const data = useData()
  return useRead(keys.friendState(otherId), (me) => data.friends.state(me, otherId))
}

export function useFriends(userId: string): DataState<User[]> {
  const data = useData()
  return useRead(keys.friends(userId), () => data.friends.friendsOf(userId), { enabled: userId !== '' })
}

/**
 * A friend button reads its own copy of the state. A polled list says who is waiting before that copy is read again,
 * so the copy is brought in line before the list is shown.
 */
function markWaiting(queryClient: QueryClient, userId: string, requestId: string) {
  queryClient.setQueryData<FriendState>(keys.friendState(userId), { state: 'incoming', requestId })
}

export function useIncomingRequests(): DataState<IncomingRequest[]> {
  const data = useData()
  const queryClient = useQueryClient()
  return useRead(
    keys.incoming,
    async (me, { signal }) => {
      const requests = await data.friends.incoming(me)
      // Cancelled by a change made here: this answer may be older than the states.
      if (signal.aborted) return requests
      for (const { request, from } of requests) markWaiting(queryClient, from.id, request.id)
      // Whoever left the list was answered or withdrawn elsewhere: read how it stands before the row moves.
      const waiting = new Set(requests.map((r) => r.from.id))
      const left = queryClient
        .getQueriesData<FriendState>({ queryKey: keys.friendStates })
        .filter(([key, friend]) => friend?.state === 'incoming' && !waiting.has(key[1] as string))
      await Promise.all(
        left.map(([queryKey]) =>
          queryClient
            .fetchQuery({ queryKey, queryFn: () => data.friends.state(me, queryKey[1] as string), staleTime: 0 })
            .catch(() => queryClient.resetQueries({ queryKey, exact: true })),
        ),
      )
      return requests
    },
    { poll: true },
  )
}

export function useSuggestions(limit: number, opts: { enabled?: boolean } = {}): DataState<User[]> {
  const data = useData()
  return useRead(keys.suggestions(limit), (me) => data.friends.suggestions(me, limit), { enabled: opts.enabled })
}

/**
 * At most 100 rows; there is no cursor. Offer Accept only when `requestStatus` is `pending`. The badge polls on its own
 * timer, so a list that changed reads its number again.
 */
export function useNotifications(limit: number): DataState<NotificationWire[]> {
  const data = useData()
  const queryClient = useQueryClient()
  const state = useRead(
    keys.notificationList(limit),
    async (me, { signal }) => {
      const list = await data.notifications.list(me, limit)
      if (signal.aborted) return list
      for (const n of list) {
        if (n.type === 'friend_request' && n.requestStatus === 'pending' && n.requestId) {
          markWaiting(queryClient, n.actorIds[0]!, n.requestId)
        }
      }
      return list
    },
    { poll: true },
  )
  useEffect(() => {
    if (state.data) void queryClient.invalidateQueries({ queryKey: keys.unread })
  }, [state.data, queryClient])
  return state
}

export function useUnreadCount(): number {
  const data = useData()
  return useRead(keys.unread, (me) => data.notifications.unreadCount(me), { poll: true }).data ?? 0
}

export function useAlertPrefs(): DataState<AlertPrefs> {
  const data = useData()
  return useRead(keys.alertPrefs, (me) => data.prefs.getAlerts(me))
}

export function useUsedModels(): string[] {
  const data = useData()
  return useRead(keys.models, () => data.posts.usedModels()).data ?? []
}

/** The signed-in account's sign-ins (provider ids, `'credential'` included). */
export function useConnectedProviders(): DataState<string[]> {
  const data = useData()
  return useRead(keys.connectedProviders, () => data.session.connectedProviders())
}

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

/** How many conversations are unread and not muted: the Messages badge. */
export function useChatUnread(): number {
  const data = useData()
  return useRead(keys.chatUnread, () => data.chat.unreadCount(), { poll: true }).data ?? 0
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

/** The sends waiting for the network or the server, and the failed ones ("Not sent · Retry"); empty when nothing is queued. */
export function usePendingSends(): readonly PendingSend[] {
  const { chat } = useData()
  return useSyncExternalStore(chat.onPendingChange, chat.pendingSends)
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

/** The ids of the friends who are online and shown. */
export function useOnlineFriends(): DataState<string[]> {
  const data = useData()
  return useRead(keys.presence, () => data.presence.online(), { poll: true })
}

/**
 * Whether to show the green dot on this person's avatar (RC-spec §4): they are in the online list, which holds friends
 * who are online and shown and nobody else. Never yourself. While the list loads, or when it fails, there is no dot.
 */
export function useIsOnline(userId: string): boolean {
  const online = useOnlineFriends()
  const me = useCurrentUser()
  return userId !== me?.id && (online.data?.includes(userId) ?? false)
}

/** "Show when I'm online". */
export function usePrivacy(): DataState<PrivacyPrefs> {
  const data = useData()
  return useRead(keys.privacy, () => data.presence.getPrivacy())
}

/** The signed-in person's stored image bytes and their quota (Settings, and the composer's quota message). */
export function useMediaUsage(): DataState<MediaUsageWire> {
  const data = useData()
  return useRead(keys.mediaUsage, () => data.media.usage())
}

/** The cohort's stored bytes and this month's uploads (Settings → Accounts). Admins only; for anyone else it stays `loading` and asks nothing. */
export function useMediaCohort(): DataState<MediaCohortWire> {
  const data = useData()
  const admin = useCurrentUser()?.role === 'admin'
  return useRead(keys.mediaCohort, () => data.media.cohort(), { enabled: admin })
}

/** Admins only; for anyone else it stays `loading` and asks nothing. */
export function useAccounts(): DataState<AccountSummary[]> {
  const data = useData()
  const admin = useCurrentUser()?.role === 'admin'
  return useRead(keys.accounts, () => data.admin.accounts(), { enabled: admin })
}

/**
 * What this device has stored for the app, for Settings; `null` when the browser cannot say, `undefined` until it has.
 * Not behind the session and not app data, so it is read the same offline.
 */
export function useStorageEstimate(): { usage: number; quota: number } | null | undefined {
  const data = useData()
  return useQuery({
    queryKey: keys.storage,
    queryFn: () => data.device.storageEstimate(),
    staleTime: STALE_MS,
    networkMode: 'always',
  }).data
}

// --- The proxy routes (PLAN M6.5, SPEC §6.5): GitHub and the embed check. They need a session (the server says 401), but
// not the app data's session gate: they are read by cards and viewers already behind it.

const MINUTE = 60_000

/**
 * Retries once, except for an answer: rate-limited (trying again makes it worse), missing, refused or signed out. A
 * network failure, an upstream error or a reply that does not fit is tried again.
 */
const proxyRetry = (failures: number, error: ApiClientError) =>
  failures < 1 && !['rate_limited', 'not_found', 'conflict', 'invalid_input', 'forbidden', 'unauthenticated', 'blocked_url'].includes(error.code)

const PROXY = { retry: proxyRetry, refetchOnWindowFocus: false } as const

/** A repo's metadata and its live site (§6.5.2). Fresh for 10 minutes, the server's cache time. */
export function useRepoInfo(owner: string, repo: string): UseQueryResult<RepoInfo, ApiClientError> {
  return useQuery<RepoInfo, ApiClientError>({
    ...PROXY,
    queryKey: keys.githubRepo(owner, repo),
    queryFn: ({ signal }) => getJson(DATA_ROUTES.githubRepo(owner, repo), RepoInfoSchema, { signal }),
    staleTime: 10 * MINUTE,
    enabled: owner !== '' && repo !== '',
  })
}

/** The recursive tree at `ref`, or one level of `path` (§6.5.4). */
export function useRepoTree(owner: string, repo: string, ref: string, path?: string): UseQueryResult<RepoTree, ApiClientError> {
  return useQuery<RepoTree, ApiClientError>({
    ...PROXY,
    queryKey: keys.githubTree(owner, repo, ref, path),
    queryFn: ({ signal }) => getJson(DATA_ROUTES.githubTree(owner, repo, ref, path), RepoTreeSchema, { signal }),
    staleTime: 60 * MINUTE,
    enabled: owner !== '' && repo !== '' && ref !== '',
  })
}

/** One file; nothing is read until there is a `path`. */
export function useRepoFile(owner: string, repo: string, ref: string, path: string | undefined): UseQueryResult<RepoFile, ApiClientError> {
  return useQuery<RepoFile, ApiClientError>({
    ...PROXY,
    queryKey: keys.githubFile(owner, repo, ref, path ?? ''),
    queryFn: ({ signal }) => getJson(DATA_ROUTES.githubFile(owner, repo, ref, path!), RepoFileSchema, { signal }),
    staleTime: 60 * MINUTE,
    enabled: owner !== '' && repo !== '' && ref !== '' && path !== undefined && path !== '',
  })
}

/** The rendered README; `html: null` when the repo has none. */
export function useReadme(owner: string, repo: string): UseQueryResult<Readme, ApiClientError> {
  return useQuery<Readme, ApiClientError>({
    ...PROXY,
    queryKey: keys.githubReadme(owner, repo),
    queryFn: ({ signal }) => getJson(DATA_ROUTES.githubReadme(owner, repo), ReadmeSchema, { signal }),
    staleTime: 10 * MINUTE,
    enabled: owner !== '' && repo !== '',
  })
}

/** May the live-app viewer frame `url` (§6.5.5)? Nothing is sent until there is a URL. */
export function useEmbedCheck(url: string | undefined): UseQueryResult<EmbedCheck, ApiClientError> {
  return useQuery<EmbedCheck, ApiClientError>({
    ...PROXY,
    queryKey: keys.embedCheck(url ?? ''),
    queryFn: ({ signal }) => getJson(DATA_ROUTES.embedCheck(url!), EmbedCheckSchema, { signal }),
    staleTime: 60 * MINUTE,
    enabled: url !== undefined && url !== '',
  })
}

/**
 * The preview card of a link that is not a repository or a video (SPEC §6.6), read from the page by the server. Used by
 * the composer; feeds render the stored snapshot and never call this. Nothing is sent until there is a URL. A day is the
 * server's cache time.
 */
export function useLinkPreview(url: string | undefined): UseQueryResult<LinkPreviewResponse, ApiClientError> {
  return useQuery<LinkPreviewResponse, ApiClientError>({
    ...PROXY,
    queryKey: keys.linkPreview(url ?? ''),
    queryFn: ({ signal }) => getJson(DATA_ROUTES.linkPreview(url!), LinkPreviewSchema, { signal }),
    staleTime: 60 * MINUTE,
    enabled: url !== undefined && url !== '',
  })
}

// --- The code market (PLAN MK.8) ------------------------------------------------------------------------------------------

export interface CursorPagedState<T> extends DataState<T[]> {
  hasMore: boolean
  loadMore(): void
  loadingMore: boolean
  /** The next page failed; `loadMore` tries it again. */
  loadMoreError: boolean
}

/** Pages with an opaque cursor, each item once (a page can repeat what an earlier one held: offset cursors, MK ruling 16). */
function useCursorPages<T>(
  queryKey: QueryKey,
  read: (cursor: string | undefined) => Promise<{ items: T[]; nextCursor: string | null }>,
  idOf: (item: T) => string,
  opts: { enabled?: boolean } = {},
): CursorPagedState<T> {
  const online = useOnline()
  const session = useSession()
  const me = session.data?.user.id
  const query = useInfiniteQuery({
    ...READ,
    queryKey,
    queryFn: ({ pageParam }) => read(pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: me !== undefined && (opts.enabled ?? true),
  })
  const items = query.data && [...new Map(query.data.pages.flatMap((p) => p.items).map((item) => [idOf(item), item])).values()]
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

/** The market list for one filter set, 10 a page, each listing once. The caller debounces `q`. A change of the live socket marks it stale; it reads again when shown. */
export function useMarket(q: Partial<MarketQuery>): CursorPagedState<MarketCardWire> {
  const data = useData()
  return useCursorPages(keys.marketList(q), (cursor) => data.market.search(q, cursor), (card) => card.postId)
}

/** One listing with the reader's own save and rating. `not_found` for an unlisted listing that is not the reader's. */
export function useListing(postId: string | undefined): DataState<ListingWire> {
  const data = useData()
  return useRead(keys.listing(postId ?? ''), () => data.market.listing(postId!), { enabled: postId !== undefined, poll: true })
}

/** The reviews of a listing, newest first, 20 a page. */
export function useListingRatings(postId: string): CursorPagedState<RatingWire> {
  const data = useData()
  return useCursorPages(keys.listingRatings(postId), (cursor) => data.market.ratings(postId, cursor), (rating) => rating.user.id)
}

/** "Popular in the market": up to 3 listings, empty when there are none. */
export function usePopularListings(opts: { enabled?: boolean } = {}): DataState<MarketCardWire[]> {
  const data = useData()
  return useRead(keys.marketPopular, () => data.market.popular(), { enabled: opts.enabled, poll: true })
}

/** Tags that start with `prefix` (at most 8); nothing is asked for a blank one. The caller debounces. */
export function useTagSuggestions(prefix: string, opts: { enabled?: boolean } = {}): DataState<TagSuggestion[]> {
  const data = useData()
  return useRead(keys.marketTags(prefix), () => data.market.tags(prefix), { enabled: prefix.trim() !== '' && (opts.enabled ?? true) })
}

/** Saves or unsaves a listing; the change shows at once and is taken back when refused (see `MarketRepo`). */
export function useSaveListing(): (postId: string, on: boolean) => Promise<SaveResult> {
  const data = useData()
  return useCallback((postId, on) => data.market.setSaved(postId, on), [data])
}

/** Rates (1 to 5, with an optional review) or removes the person's rating; the change shows at once and is taken back when refused. */
export function useRateListing(): {
  rate(postId: string, input: { stars: Stars; review?: string }): Promise<RatingResult>
  unrate(postId: string): Promise<RatingResult>
} {
  const data = useData()
  return useMemo(() => ({ rate: (postId, input) => data.market.rate(postId, input), unrate: (postId) => data.market.unrate(postId) }), [data])
}

/**
 * Records that the person used a listing (copy, GitHub, template). Fire and forget: it returns nothing and never shows an
 * error, whatever the answer (a 429, offline, a listing that went) is: the use is a count, not something the person did on purpose.
 */
export function useRecordUse(): (postId: string, via: ListingUseVia) => void {
  const data = useData()
  return useCallback(
    (postId, via) => {
      data.market.recordUse(postId, via).catch(() => undefined)
    },
    [data],
  )
}

/** Lists a post (or edits its listing, or lists it again). */
export function usePutListing(): (postId: string, input: ListingInput) => Promise<ListingWire> {
  const data = useData()
  return useCallback((postId, input) => data.market.putListing(postId, input), [data])
}

/** Takes a post out of the market. Saves, ratings and the used count are kept. */
export function useUnlist(): (postId: string) => Promise<void> {
  const data = useData()
  return useCallback((postId) => data.market.unlist(postId), [data])
}

/** Admins only: removes one person's whole rating and review. */
export function useRemoveRating(): (postId: string, userId: string) => Promise<void> {
  const data = useData()
  return useCallback((postId, userId) => data.market.removeRating(postId, userId), [data])
}
