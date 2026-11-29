import { useTranslation } from 'react-i18next'

export const MAIN_ID = 'main-content'

/** First focusable element (SPEC §10.1): jumps keyboard users past the navigation to <main>. */
export function SkipLink() {
  const { t } = useTranslation()
  return (
    <a
      href={`#${MAIN_ID}`}
      onClick={(e) => {
        // Focus <main> without adding a hash entry to the history.
        e.preventDefault()
        document.getElementById(MAIN_ID)?.focus()
      }}
      className="sr-only focus:not-sr-only focus:fixed focus:start-2 focus:top-2 focus:z-50 focus:rounded-control focus:bg-panel focus:px-4 focus:py-3 focus:font-semibold focus:text-ink"
    >
      {t('app.skipToContent')}
    </a>
  )
}
