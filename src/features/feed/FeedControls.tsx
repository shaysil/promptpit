import { ChevronDownIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useDeferredMenu } from '@/components/useDeferredMenu'
import type { FeedFilter, FeedTab } from '@/data/types'
import { once } from '@/lib/deferred'
import { cn } from '@/lib/utils'
import { TABS, homeHref } from './params'

// The filter menu (Base UI's menu) loads on the first touch of the button, not with the feed (SPEC §10.2).
const loadMenu = once(() => import('./FilterMenuPopup'))

/** The two underlined tabs, and at the inline-end one text button that opens the filter menu (NETWORK §3). */
export function FeedControls({ tab, filter }: { tab: FeedTab; filter: FeedFilter }) {
  const { t } = useTranslation()
  const { Popup, hint, plainProps } = useDeferredMenu(loadMenu)
  const filterName = (value: FeedFilter) => t(value === 'all' ? 'feed.filter.allPosts' : `feed.filter.${value}`)
  const buttonProps = {
    type: 'button',
    'aria-label': t('feed.filterButton', { filter: filterName(filter) }),
    className: 'flex min-w-11 items-center justify-end gap-1 text-label font-medium text-muted',
  } as const
  const button = (
    <button {...buttonProps} {...plainProps}>
      {filterName(filter)}
      <ChevronDownIcon aria-hidden className="size-4 shrink-0" />
    </button>
  )
  return (
    // 45 px with the 1 px line, so the tabs themselves are 44.
    <div className="flex h-[45px] items-stretch justify-between gap-4 border-b border-line max-sm:bg-bg max-sm:px-4 sm:mb-3 sm:px-1">
      <div role="group" aria-label={t('feed.tabsLabel')} className="flex gap-5">
        {TABS.map((value) => (
          <Link
            key={value}
            to={homeHref(value, filter)}
            aria-current={value === tab ? 'page' : undefined}
            className={cn(
              'relative flex min-w-11 items-center justify-center px-0.5 text-label font-medium text-muted',
              value === tab &&
                "font-semibold text-brand-text before:absolute before:inset-x-0 before:bottom-0 before:h-[3px] before:bg-brand-mark before:content-['']",
            )}
          >
            {t(`feed.tab.${value}`)}
          </Link>
        ))}
      </div>
      {Popup ? <Popup tab={tab} filter={filter} trigger={buttonProps} hint={hint} filterName={filterName} /> : button}
    </div>
  )
}
