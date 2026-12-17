import { onlineManager, useQueryClient } from '@tanstack/react-query'
import { createContext, useContext, useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { SessionInfo } from '@shared/data-api.ts'
import { createHttpDataLayer } from './http/layer'
import { keys } from './http/keys'
import { once, prefetch, whenIdle } from '@/lib/deferred'
import type { Realtime } from './realtime'
import { startIdleWatch } from './idle'
import { socketUrl } from './realtime-cache'
import type { DataLayer } from './repos'

// The socket client loads once someone is signed in, not with the feed (SPEC §10.2). Until it has, the live queries poll.
const loadRealtime = once(() => import('./realtime'))

const DataContext = createContext<DataLayer | null>(null)
const RealtimeContext = createContext<Realtime | null>(null)

/** The live socket, or null when signed out (or in a test that did not give one). */
export function useRealtime(): Realtime | null {
  return useContext(RealtimeContext)
}

/**
 * Starts the live socket while someone is signed in and stops it when they go. It only watches the session cache (no
 * request of its own), so nothing starts before the app has read the session.
 */
function RealtimeHost({ layer, children }: { layer: DataLayer; children: ReactNode }) {
  const queryClient = useQueryClient()
  // Not a `useQuery`: an observer would put its own (missing) `queryFn` on the session query that `useSession` reads.
  const subscribe = useCallback(
    (onChange: () => void) =>
      queryClient.getQueryCache().subscribe((event) => event.type === 'updated' && event.query.queryKey[0] === keys.session[0] && onChange()),
    [queryClient],
  )
  const info = useSyncExternalStore(
    subscribe,
    () => queryClient.getQueryData<SessionInfo | null>(keys.session),
  )
  const me = info?.user.id
  const [realtime, setRealtime] = useState<Realtime | null>(null)
  useEffect(() => {
    if (me === undefined) return
    let live = true
    let started: Realtime | undefined
    let stopWaiting: (() => void) | undefined
    const begin = () =>
      loadRealtime().then(
        ({ createRealtime }) => {
          if (!live) return
          started = createRealtime({
            queryClient,
            url: socketUrl(window.location),
            me,
            // The session cache may still be fresh for 30 s: make the next read go to the server.
            onSessionEnded: () => layer.session.stale?.(),
            onSessionRead: () => queryClient.getQueryData<SessionInfo | null>(keys.session)?.user.id === me,
          })
          started.start()
          setRealtime(started)
        },
        // The chunk could not load (offline, an old file name after a deploy): the live queries keep polling, and the load is
        // tried again when the network is back.
        () => {
          if (!live || stopWaiting) return
          stopWaiting = onlineManager.subscribe((online) => {
            if (!online) return
            stopWaiting?.()
            stopWaiting = undefined
            void begin()
          })
        },
      )
    void begin()
    // Sign out after 1 h without activity (SPEC §6.1, src/data/idle.ts).
    const stopIdle = startIdleWatch({
      signOut: () => layer.session.signOut(),
      expire: () => layer.session.expire?.(),
      keepAlive: () => {
        layer.session.stale?.()
        layer.session.current().catch(() => {})
      },
    })
    // The chat code (the Messages badge, a thread) loads at its first call; fetching it when idle makes that call quick.
    const cancelIdle = whenIdle(() => {
      prefetch(() => import('./http/chat'))
      // The same for the image upload (the composer) and the market (saving a listing); both load at their first call.
      prefetch(() => import('./http/media'))
      prefetch(() => import('./http/market'))
    })
    return () => {
      live = false
      stopIdle()
      cancelIdle()
      stopWaiting?.()
      started?.stop()
      setRealtime(null)
    }
  }, [me, queryClient, layer])
  return <RealtimeContext.Provider value={me === undefined ? null : realtime}>{children}</RealtimeContext.Provider>
}

/**
 * The one place that chooses the data-layer implementation (SPEC §8.3). Without a `layer` prop it creates the HTTP
 * layer once, on the surrounding QueryClient, and runs the live socket for the signed-in person; tests pass their own
 * layer and, if they want a socket, their own `realtime` (`null` for none). Creating the layer sends nothing.
 */
export function DataProvider({
  layer,
  realtime,
  children,
}: {
  layer?: DataLayer
  realtime?: Realtime | null
  children: ReactNode
}) {
  const queryClient = useQueryClient()
  const [fallback] = useState(() => layer ?? createHttpDataLayer({ queryClient }))
  const value = layer ?? fallback
  // A test layer gets no socket of its own.
  const live = layer === undefined && realtime === undefined
  return (
    <DataContext.Provider value={value}>
      {live ? (
        <RealtimeHost layer={value}>{children}</RealtimeHost>
      ) : (
        <RealtimeContext.Provider value={realtime ?? null}>{children}</RealtimeContext.Provider>
      )}
    </DataContext.Provider>
  )
}

export function useData(): DataLayer {
  const layer = useContext(DataContext)
  if (!layer) throw new Error('useData must be used inside <DataProvider>')
  return layer
}
