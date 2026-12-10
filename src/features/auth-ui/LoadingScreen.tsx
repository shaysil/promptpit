import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { WordmarkStatic } from '@/app/layouts/Wordmark'
import { Mascot } from '@/design/Mascot'

/** The page stays empty this long before anything shows, so a quick session read never flashes (MASCOT.md §5). */
const LOADING_DELAY_MS = 400

/**
 * When the wait now on screen began. App start is one wait shown by two screens: the router's start-up fallback while
 * the first page's code loads, then RequireSession's while the session is read. The second mounts in the same commit
 * as the first unmounts and picks up this time, so the 400 ms count goes on and Pit does not vanish and come back.
 */
let waitingSince: number | undefined

/**
 * The full-screen loading while the app starts and reads the session (`RequireSession`; docs/design/MASCOT.md §5). For
 * the first 400 ms only the empty `--brand-soft` page shows, a render delay and not an animation. After that the Ring P
 * mark and wordmark sit at the inline start, and Pit walks above "Loading". When loading ends the parent swaps this out
 * at once, with no exit animation. The one place in the app where Pit moves (SPEC §7.3 exception, §13.1); it appears
 * nowhere else. The container is the status named "Loading" the whole time, including the empty first 400 ms; Pit is
 * `aria-hidden`.
 */
export function LoadingScreen() {
  const { t } = useTranslation()
  // Read while rendering, when the screen being replaced is still mounted and its wait still recorded.
  const [since] = useState(() => waitingSince ?? Date.now())
  const [shown, setShown] = useState(() => Date.now() - since >= LOADING_DELAY_MS)
  useEffect(() => {
    // The one being replaced clears its record first (unmount effects run before mount effects), then this sets it.
    waitingSince = since
    return () => {
      if (waitingSince === since) waitingSince = undefined
    }
  }, [since])
  useEffect(() => {
    if (shown) return
    const timer = setTimeout(() => setShown(true), LOADING_DELAY_MS - (Date.now() - since))
    return () => clearTimeout(timer)
  }, [shown, since])
  return (
    <div role="status" aria-label={t('auth.loading')} className="flex min-h-dvh flex-col bg-brand-soft text-ink">
      {shown ? (
        <>
          <div className="px-4 pt-3 sm:px-10 sm:pt-7">
            <WordmarkStatic />
          </div>
          <div className="flex flex-1 items-center justify-center px-4 pb-10 sm:pb-14">
            <div className="flex flex-col items-center gap-5">
              {/* 200 px wide below 640 px and 260 px from 640 px; the height follows the viewBox. */}
              <Mascot expression="walk" size={260} className="h-auto w-[200px] sm:w-[260px]" />
              <p className="text-body font-medium text-muted">{t('auth.loading')}</p>
            </div>
          </div>
        </>
      ) : null}
    </div>
  )
}
