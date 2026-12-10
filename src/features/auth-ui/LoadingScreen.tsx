import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { WordmarkStatic } from '@/app/layouts/Wordmark'
import { Mascot } from '@/design/Mascot'

/** The page stays empty this long before anything shows, so a quick session read never flashes (MASCOT.md §5). */
const LOADING_DELAY_MS = 400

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
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), LOADING_DELAY_MS)
    return () => clearTimeout(timer)
  }, [])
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
