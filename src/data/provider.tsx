import { useQueryClient } from '@tanstack/react-query'
import { createContext, useContext, useCallback, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { SessionInfo } from '@shared/data-api.ts'
import { createHttpDataLayer } from './http/layer'
import { keys } from './http/keys'
import { createRealtime, socketUrl, type Realtime } from './realtime'
import type { DataLayer } from './repos'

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
  const realtime = useMemo(
    () =>
      me === undefined
        ? null
        : createRealtime({
            queryClient,
            url: socketUrl(window.location),
            me,
            // The session cache may still be fresh for 30 s: make the next read go to the server.
            onSessionEnded: () => layer.session.stale?.(),
            onSessionRead: () => queryClient.getQueryData<SessionInfo | null>(keys.session)?.user.id === me,
          }),
    [me, queryClient, layer],
  )
  useEffect(() => {
    realtime?.start()
    return () => realtime?.stop()
  }, [realtime])
  return <RealtimeContext.Provider value={realtime}>{children}</RealtimeContext.Provider>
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
