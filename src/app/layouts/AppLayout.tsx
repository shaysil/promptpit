import { Outlet, useMatches } from 'react-router'
import { cn } from '@/lib/utils'
import { useBreakpoint } from '../useBreakpoint'
import { BottomNav } from './BottomNav'
import { MAIN_ID, SkipLink } from './SkipLink'
import { TopBar } from './TopBar'
import { Wordmark } from './Wordmark'

/** Route `handle.chrome === false` hides the phone top bar and tab bar (full-screen pages). */
export interface RouteHandle {
  chrome?: boolean
}

/** The signed-in shell (SPEC §6.1): phones get a logo-only top bar and the five-tab bar; from 640 px, one top bar. */
export function AppLayout() {
  const bp = useBreakpoint()
  const phone = bp === 'phone'
  // /compose is full screen on phones: no top bar, no tab bar.
  const chrome = !useMatches().some((m) => (m.handle as RouteHandle | undefined)?.chrome === false)
  const phoneChrome = phone && chrome
  return (
    <div className="min-h-dvh bg-page text-ink">
      <SkipLink />
      {phoneChrome ? (
        <header className="sticky top-0 z-30 flex h-[52px] items-center border-b border-line bg-panel px-4">
          <Wordmark />
        </header>
      ) : null}
      {phone ? null : <TopBar />}
      <main
        id={MAIN_ID}
        tabIndex={-1}
        className={cn(
          'mx-auto w-full max-w-[1184px] min-w-0 outline-none',
          // The last row must scroll clear of the tab bar (--phone-bottom-clearance, index.css).
          phone ? (chrome ? 'px-2.5 pt-3 pb-[var(--phone-bottom-clearance)]' : 'px-2.5 pt-3 pb-6') : 'px-4 py-4 lg:px-6',
        )}
      >
        <Outlet />
      </main>
      {phoneChrome ? <BottomNav /> : null}
    </div>
  )
}
