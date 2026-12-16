import type { ReactNode } from 'react'
import { Outlet, useMatches } from 'react-router'
import { ChatDock } from '@/features/chat-dock/ChatDock'
import { useWarnWhilePending } from '@/features/messages/useWarnWhilePending'
import { InstallBanner } from '@/features/pwa/InstallBanner'
import { IosInstallSheet } from '@/features/pwa/IosInstallSheet'
import { cn } from '@/lib/utils'
import { useBreakpoint, useThreeColumns } from '../useBreakpoint'
import { BottomNav } from './BottomNav'
import { MAIN_ID, SkipLink } from './SkipLink'
import { TopBar } from './TopBar'
import { Wordmark } from './Wordmark'

/**
 * Route `handle.chrome === false` hides the phone top bar and tab bar (full-screen pages). `handle.columns` is the
 * network layout of NETWORK §2 (home): from 1120 px three columns, from 640 px one centred column; `start` and `end`
 * fill the side columns.
 */
export interface RouteHandle {
  chrome?: boolean
  columns?: boolean
  start?: ReactNode
  end?: ReactNode
}

/**
 * The signed-in shell (SPEC §6.1, NETWORK §2): phones get a logo-only top bar and the seven-tab bar; from 640 px, one
 * top bar. A column route (home) is 232 / up to 560 / 288 px in at most 1176 px from 1120 px, one column of at most
 * 560 px from 640 px. The route's handle fills the two side slots; they are only mounted with the three columns.
 */
export function AppLayout() {
  // A queued chat message is lost when the tab closes, whichever screen is open (RC-spec §8).
  useWarnWhilePending()
  const bp = useBreakpoint()
  const phone = bp === 'phone'
  const handles = useMatches().map((m) => m.handle as RouteHandle | undefined)
  // /compose is full screen on phones: no top bar, no tab bar.
  const chrome = !handles.some((h) => h?.chrome === false)
  const phoneChrome = phone && chrome
  const columnHandle = handles.find((h) => h?.columns === true)
  const columnRoute = columnHandle !== undefined
  const threeColumns = useThreeColumns() && !phone && columnRoute
  const oneColumn = !phone && !threeColumns && columnRoute

  const main = (
    <main
      id={MAIN_ID}
      tabIndex={-1}
      className={cn(
        'w-full min-w-0 outline-none',
        // The last row must scroll clear of the tab bar (--phone-bottom-clearance, index.css).
        phone && (chrome ? 'px-2.5 pt-3 pb-[var(--phone-bottom-clearance)]' : 'px-2.5 pt-3 pb-6'),
        // One centred column: the feed card is the whole 560 px, so it has no side padding (at 640 px that leaves 40 px).
        oneColumn && 'mx-auto max-w-[560px] py-4',
        !phone && !threeColumns && !oneColumn && 'mx-auto max-w-[1176px] px-4 py-4 lg:px-6',
        threeColumns && 'py-4',
        // From 1120 px the chat dock may cover the bottom of the page: it sets --dock-clearance (the bubble, the heads above it, or an open window), and so do the home side columns.
        !phone && 'min-[1120px]:pb-[calc(1rem+var(--dock-clearance))]',
      )}
    >
      <Outlet />
    </main>
  )

  return (
    <div className="min-h-dvh bg-page text-ink">
      <SkipLink />
      {phoneChrome ? (
        <header className="sticky top-0 z-30 flex h-[52px] items-center border-b border-line bg-panel px-4">
          <Wordmark />
        </header>
      ) : null}
      {phone ? null : <TopBar />}
      {threeColumns ? (
        <div
          data-slot="columns"
          className="mx-auto grid w-full max-w-[1176px] grid-cols-[232px_minmax(0,560px)_288px] items-start justify-center gap-6 px-6"
        >
          <div data-slot="profile-summary-column" className="min-w-0 pt-4 pb-[calc(1rem+var(--dock-clearance))]">
            {columnHandle?.start}
          </div>
          {main}
          <div data-slot="side-column" className="min-w-0 pt-4 pb-[calc(1rem+var(--dock-clearance))]">
            {columnHandle?.end}
          </div>
        </div>
      ) : (
        main
      )}
      {phoneChrome ? <BottomNav /> : null}
      <InstallBanner />
      <IosInstallSheet />
      <ChatDock />
    </div>
  )
}
