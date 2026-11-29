import { Outlet } from 'react-router'
import { MAIN_ID, SkipLink } from './SkipLink'
import { useFocusMainOnNavigate } from './useFocusMainOnNavigate'
import { Wordmark } from './Wordmark'

/** Layout for /welcome*, /invite and /onboarding (SPEC §6.2): no navigation, one centered card. */
export function AuthLayout() {
  useFocusMainOnNavigate()
  return (
    <div className="flex min-h-dvh flex-col items-center bg-bg px-4 py-8 text-ink">
      <SkipLink />
      <Wordmark className="mb-6" />
      <main
        id={MAIN_ID}
        tabIndex={-1}
        className="w-full max-w-md rounded-card border border-line bg-panel p-5 outline-none"
      >
        <Outlet />
      </main>
    </div>
  )
}
