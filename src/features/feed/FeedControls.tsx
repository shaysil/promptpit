import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router'
import { FilterPill } from '@/components/FilterPill'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { FeedFilter, FeedTab } from '@/data/types'
import { cn } from '@/lib/utils'
import { useBreakpoint } from '@/app/useBreakpoint'
import { FILTERS, TABS, homeHref } from './params'

/** The home screen's first row (CLEAN-PASS §4): the two tabs, and the filter as chips or, on phones, a pill menu. */
export function FeedControls({ tab, filter }: { tab: FeedTab; filter: FeedFilter }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const phone = useBreakpoint() === 'phone'
  return (
    <div className="mb-[3px] flex h-[45px] items-stretch justify-between gap-3 border-b border-line sm:mb-4 sm:h-[52px]">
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
      {phone ? (
        <div className="flex items-center">
          <DropdownMenu>
            <DropdownMenuTrigger render={<FilterPill aria-label={t('feed.filterButton', { filter: t(filter === 'all' ? 'feed.filter.allPosts' : `feed.filter.${filter}`) })} />}>
              {t(filter === 'all' ? 'feed.filter.allPosts' : `feed.filter.${filter}`)}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-40">
              <DropdownMenuRadioGroup value={filter} onValueChange={(value) => void navigate(homeHref(tab, value as FeedFilter))}>
                {FILTERS.map((value) => (
                  <DropdownMenuRadioItem key={value} value={value} closeOnClick className="min-h-11">
                    {t(`feed.filter.${value}`)}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ) : (
        <div role="group" aria-label={t('feed.filterLabel')} className="flex items-center gap-2">
          {FILTERS.map((value) => (
            <Link
              key={value}
              to={homeHref(tab, value)}
              aria-current={value === filter ? 'page' : undefined}
              className="flex h-11 items-center rounded-pill"
            >
              <span
                className={cn(
                  'flex h-8 min-w-11 items-center justify-center rounded-pill border px-3.5 text-label',
                  value === filter ? 'border-ink bg-ink text-bg' : 'border-line-strong bg-bg text-ink',
                )}
              >
                {t(`feed.filter.${value}`)}
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}
