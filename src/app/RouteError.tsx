import { ErrorState, OfflineState } from '@/components/DataStates'
import { useOnline } from '@/data'

const reload = () => window.location.reload()

/**
 * The root route's error element: a route whose code or data failed to load (most often a page chunk fetched while
 * offline) shows Pit's problem state instead of React Router's default page (MASCOT.md §3). Offline it is the offline
 * state with its hint, otherwise the load error; Retry reloads the page, which fetches the code again.
 */
export function RouteError() {
  const online = useOnline()
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-page text-ink">
      {online ? <ErrorState mascot="error" onRetry={reload} /> : <OfflineState mascot="offline" onRetry={reload} />}
    </main>
  )
}
