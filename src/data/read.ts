// The reading core of the data hooks (PLAN MK.12): the state shape, the shared query options, the session and the live flag,
// and `useRead`. Internal to src/data/: `hooks.ts` re-exports what the UI may use; `market-hooks.ts`, `chat-hooks.ts`, `screen-hooks.ts` and
// `github-hooks.ts` (lazy screens only) build on the rest. Not re-exported by index.ts.
import { useQuery, type QueryKey } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'
import type { SessionInfo } from '@shared/data-api.ts'
import { DataError } from './errors'
import { STALE_MS, keys } from './http/keys'
import { useOnline } from './online'
import { useData, useRealtime } from './provider'
import type { ConnectionState } from './realtime'

export interface DataState<T> {
  data: T | undefined
  status: 'loading' | 'ready' | 'offline' | 'error'
  error?: DataError
  refetch(): void
}

export const POLL_MS = 30_000

/** Reads retry once on `server` errors (timeouts included), never on 4xx. */
const retry = (failures: number, error: Error) =>
  failures < 1 && error instanceof DataError && error.code === 'server'

export const READ = { retry, staleTime: STALE_MS, refetchOnWindowFocus: true } as const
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

export function toState<T>(query: QueryLike<T>, online: boolean): DataState<T> {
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

/**
 * Data hooks wait for the session and report the session's own loading, offline or error state. Signed out, they stay
 * `loading` with no data, whatever the cache holds.
 */
export function behindSession<T>(session: DataState<SessionInfo | null>, state: DataState<T>): DataState<T> {
  if (session.status === 'ready' && session.data) return state
  const status = session.status === 'ready' ? 'loading' : session.status
  return { data: undefined, status, error: session.error, refetch: session.refetch }
}

export function useRead<T>(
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

