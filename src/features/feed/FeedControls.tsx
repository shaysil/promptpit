import { ChevronDownIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { FeedFilter, FeedTab } from '@/data/types'
import { cn } from '@/lib/utils'
import { FILTERS, TABS, homeHref } from './params'

/** The two underlined tabs, and at the inline-end one text button that opens the filter menu (NETWORK §3). */
export function FeedControls({ tab, filter }: { tab: FeedTab; filter: FeedFilter }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const filterName = (value: FeedFilter) => t(value === 'all' ? 'feed.filter.allPosts' : `feed.filter.${value}`)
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
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <button
              type="button"
              aria-label={t('feed.filterButton', { filter: filterName(filter) })}
              className="flex min-w-11 items-center justify-end gap-1 text-label font-medium text-muted"
            />
          }
        >
          {filterName(filter)}
          <ChevronDownIcon aria-hidden className="size-4 shrink-0" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-40">
          <DropdownMenuRadioGroup value={filter} onValueChange={(value) => void navigate(homeHref(tab, value as FeedFilter))}>
            {FILTERS.map((value) => (
              <DropdownMenuRadioItem key={value} value={value} closeOnClick className="min-h-11">
                {filterName(value)}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
