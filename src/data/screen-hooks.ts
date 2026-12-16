// The read hooks only the lazy screens use (people, profile, post detail, alerts, settings; PLAN M2.10). Those chunks import this file,
// directly (never through the `@/data` barrel), so the feed entry does not carry them (SPEC §10.2). Same rules as ./hooks.ts: offline
// gives `status: 'offline'` and no data (SPEC §6.13).
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import type { AccountSummary, IncomingRequest, LikersWire, MediaCohortWire, MediaUsageWire, NotificationWire } from '@shared/data-api.ts'
import { STALE_MS, keys } from './http/keys'
import { LIMITS } from './limits'
import { useData } from './provider'
import { useRead, type DataState } from './read'
import type { AlertPrefs, Comment, FriendState, Post, User } from './types'
import { useCurrentUser } from './hooks'

/** The profile's Projects card: this person's posts with a repo, newest first. One page, 50 at most. */
export function useUserProjects(userId: string): DataState<Post[]> {
  const data = useData()
  return useRead(keys.userProjects(userId), async () =>
    (await data.posts.byAuthor(userId, LIMITS.feedPageMax, undefined, 'projects')).items,
  )
}

/** `data: null` means there is no such person; `handle` undefined waits, with no request. */
export function useUserByHandle(handle: string | undefined): DataState<User | null> {
  const data = useData()
  return useRead(keys.userByHandle(handle ?? ''), async () => (await data.users.getByHandle(handle!)) ?? null, {
    enabled: handle !== undefined,
  })
}

export function useComments(postId: string, latest?: number): DataState<Comment[]> {
  const data = useData()
  return useRead(keys.comments(postId, latest), () =>
    data.comments.list(postId, latest === undefined ? undefined : { latest }),
  )
}

export function useLikers(postId: string): DataState<LikersWire> {
  const data = useData()
  return useRead(keys.likers(postId), () => data.likes.likers(postId))
}

export function useFriendState(otherId: string): DataState<FriendState> {
  const data = useData()
  return useRead(keys.friendState(otherId), (me) => data.friends.state(me, otherId))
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
