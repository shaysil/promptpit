import { Outlet, useMatches } from 'react-router'
import { cn } from '@/lib/utils'
import { useBreakpoint } from '../useBreakpoint'
import { BottomNav } from './BottomNav'
import { CurrentUserLink } from './CurrentUserLink'
import { IconRail } from './IconRail'
import { NewPostButton } from './NewPostButton'
import { RightRail } from './RightRail'
import { SideNav } from './SideNav'
import { MAIN_ID, SkipLink } from './SkipLink'
import { Wordmark } from './Wordmark'

/** Route `handle.chrome === false` hides the phone top bar, tab bar and New post button (full-screen pages). */
export interface RouteHandle {
  chrome?: boolean
}

/** The signed-in shell (SPEC §6.1): phone top bar + tab bar + floating New post, tablet icon rail, desktop three columns. */
export function AppLayout() {
  const bp = useBreakpoint()
  // /compose is full screen on phones: no top bar, no tab bar, no New post button.
  const chrome = !useMatches().some((m) => (m.handle as RouteHandle | undefined)?.chrome === false)
  const phoneChrome = bp === 'phone' && chrome
  return (
    <div className="min-h-dvh bg-bg text-ink">
      <SkipLink />
      {phoneChrome ? (
        <header className="sticky top-0 z-30 flex h-[52px] items-center justify-between bg-panel ps-4 pe-2.5">
          <Wordmark />
          <CurrentUserLink />
        </header>
      ) : null}
      <div className="mx-auto flex w-full max-w-[80rem]">
        {bp === 'tablet' ? <IconRail /> : null}
        {bp === 'desktop' ? <SideNav /> : null}
        <main
          id={MAIN_ID}
          tabIndex={-1}
          className={cn(
            'min-w-0 flex-1 outline-none',
            // The last row must scroll clear of the tab bar and the floating button (--phone-bottom-clearance, index.css).
            bp === 'phone' && (chrome ? 'px-2.5 pt-3 pb-[var(--phone-bottom-clearance)]' : 'px-2.5 pt-3 pb-6'),
            bp === 'tablet' && 'px-4 py-4',
            bp === 'desktop' && 'border-x border-line px-6 py-4',
          )}
        >
          {/* The centre column: max 640 px (SPEC §6.1). */}
          <div className={cn(bp !== 'phone' && 'mx-auto w-full max-w-160')}>
            <Outlet />
          </div>
        </main>
        {bp === 'desktop' ? <RightRail /> : null}
      </div>
      {phoneChrome ? (
        <>
          <BottomNav />
          <NewPostButton variant="floating" />
        </>
      ) : null}
    </div>
  )
}
