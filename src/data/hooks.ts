// Read hooks over the repositories (SPEC §8.3, PLAN M2.10). Changes go through useData(); they invalidate these.
// Offline, every hook gives `status: 'offline'` and no data, never stale data (SPEC §6.13). The one exception is the
// list of sign-in providers, which is not app data (see useSocialProviders).
//
// The feed entry carries this file, so it holds only the hooks eager code uses. The rest sit in files that only lazy chunks import,
// directly and never through the `@/data` barrel (SPEC §10.2): ./chat-hooks.ts, ./screen-hooks.ts (people, profile, alerts, settings),
// ./github-hooks.ts and ./market-hooks.ts. A new hook goes in one of them unless something in the first-paint chunk calls it.
import { useInfiniteQuery, useQuery, useQueryClient, type InfiniteData, type QueryKey, type UseQueryResult } from '@tanstack/react-query'
import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { lastSignedInId } from './session-hint'
import { markFirstContent } from '@/lib/first-content'
import { RepoInfoSchema, type RepoInfo } from '@shared/api.ts'
import { FEED_PAGE_SIZE, DATA_ROUTES, type PostCounts } from '@shared/data-api.ts'
import type { SocialProvider } from '@shared/domain/social.ts'
import type { ListingUseVia, Reaction } from '@shared/domain/types.ts'
import { liveTiles, type LiveTileEntry } from '@shared/rules/feed.ts'
import { ApiClientError, getJson } from './api-client'
import { DataError } from './errors'
import { STALE_MS, keys } from './http/keys'
import { LIMITS } from './limits'
import { useOnline } from './online'
import { MINUTE, PROXY } from './proxy'
import { useData } from './provider'
import type { PendingSend } from './repos'
import type { FeedFilter, FeedPage, FeedTab, Post, User } from './types'

import { READ, behindSession, poll, toState, useLive, useRead, useSession, type DataState } from './read'

export { useOnline }
export { POLL_MS, poll, useConnectionState, useLive, useSession } from './read'
export type { DataState }

export interface PagedState extends DataState<Post[]> {
  hasMore: boolean
  loadMore(): void
  loadingMore: boolean
  /** The next page failed; `loadMore` tries it again. */
  loadMoreError: boolean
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

export function useUsers(): DataState<User[]> {
  const data = useData()
  return useRead(keys.users, () => data.users.list())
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

export function useFriends(userId: string): DataState<User[]> {
  const data = useData()
  return useRead(keys.friends(userId), () => data.friends.friendsOf(userId), { enabled: userId !== '' })
}

export function useUnreadCount(): number {
  const data = useData()
  return useRead(keys.unread, (me) => data.notifications.unreadCount(me), { poll: true }).data ?? 0
}

/** How many conversations are unread and not muted: the Messages badge. */
export function useChatUnread(): number {
  const data = useData()
  return useRead(keys.chatUnread, () => data.chat.unreadCount(), { poll: true }).data ?? 0
}

/** The sends waiting for the network or the server, and the failed ones ("Not sent · Retry"); empty when nothing is queued. */
export function usePendingSends(): readonly PendingSend[] {
  const { chat } = useData()
  return useSyncExternalStore(chat.onPendingChange, chat.pendingSends)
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

// --- The proxy routes (PLAN M6.5, SPEC §6.5): GitHub and the embed check. They need a session (the server says 401), but
// not the app data's session gate: they are read by cards and viewers already behind it.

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

// --- The code market (PLAN MK.8) ---------------------------------------------------------------------------------------------
// The rest of the market hooks are in ./market-hooks.ts, which only the lazy market screens import: nothing here is theirs, so
// the feed entry does not carry them. Only this one is the feed card's (Copy on a listed post).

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
