import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { ErrorState, OfflineState } from '@/components/DataStates'
import { buttonVariants } from '@/components/ui/button'
import { useOnline } from '@/data'
import { MAIN_ID } from './layouts/SkipLink'

const reload = () => window.location.reload()

/**
 * Pit's problem state for a route whose code or data failed to load (most often a page chunk fetched while offline),
 * instead of React Router's default page (MASCOT.md §3). Offline it is the offline state with its hint, otherwise the
 * load error. Retry reloads the page, which fetches the code again; Back to feed is the way out when that keeps failing
 * (an installed app may have no Back button).
 */
function LoadProblem() {
  const { t } = useTranslation()
  const online = useOnline()
  const back = (
    <Link to="/" className={buttonVariants({ variant: 'secondary' })}>
      {t('notFound.backToFeed')}
    </Link>
  )
  return online ? (
    <ErrorState mascot="error" onRetry={reload} extra={back} heading />
  ) : (
    <OfflineState mascot="offline" onRetry={reload} extra={back} heading />
  )
}

/**
 * The root route's error element, for a failure at start-up or outside the app shell: the whole page, its own <main>,
 * which takes the focus (SPEC §10.1), as the layouts' <main> does after a route change.
 */
export function RouteError() {
  const main = useRef<HTMLElement>(null)
  useEffect(() => main.current?.focus({ preventScroll: true }), [])
  return (
    <main
      ref={main}
      id={MAIN_ID}
      tabIndex={-1}
      className="flex min-h-dvh flex-col items-center justify-center bg-page text-ink outline-none"
    >
      <LoadProblem />
    </main>
  )
}

/**
 * The error element of the pages inside the app shell: the shell stays, and the state shows in its <main> (which the
 * route change already focused).
 */
export function PageError() {
  return <LoadProblem />
}
