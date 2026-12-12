import { ChevronRightIcon, PlayIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useLiveThisWeek } from '@/data'
import { useFirstContentShown } from '@/lib/first-content'
import { homeHref } from './params'

/** "Live this week" in one line, below 1120 px (NETWORK §3): opens the projects filter; absent when nothing is live. */
export function LiveRow() {
  const { t } = useTranslation()
  // After the first feed page: the projects read is a page of 50 and is not what the person came for.
  const count = useLiveThisWeek({ enabled: useFirstContentShown() }).data?.length
  if (!count) return null
  return (
    <Link
      to={homeHref('everyone', 'projects')}
      className="flex h-14 items-center gap-3 bg-bg px-4 text-label font-medium text-ink max-sm:border-b max-sm:border-line sm:mb-3 sm:rounded-card sm:border sm:border-line sm:shadow-card"
    >
      <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-pill bg-brand-soft text-brand-text">
        <PlayIcon className="size-3 fill-current" />
      </span>
      <span className="min-w-0 flex-1 truncate">{t('feed.liveRow', { count })}</span>
      <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-muted rtl:-scale-x-100" />
    </Link>
  )
}
