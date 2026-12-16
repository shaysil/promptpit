import { ChevronDownIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { MarketSort } from '@shared/market-api.ts'
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { SORTS } from './params'

type Choice = MarketSort | 'relevance'

/**
 * The sort menu (the feed filter's pattern: a text button with a chevron). With a search and no sort picked, the list is in
 * relevance order and the button says so; Newest then is a pick like any other. `onSort(undefined)` is Relevance.
 */
export function SortMenu({ sort, searching, onSort }: { sort: MarketSort | undefined; searching: boolean; onSort(sort: MarketSort | undefined): void }) {
  const { t } = useTranslation()
  const current: Choice = sort ?? (searching ? 'relevance' : 'newest')
  const name = t(`market.page.sort.${current}`)
  const choices: Choice[] = searching ? ['relevance', ...SORTS] : [...SORTS]
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button type="button" aria-label={t('market.page.sortButton', { sort: name })} className="flex min-h-11 min-w-11 items-center justify-end gap-1 text-label font-medium text-muted" />
        }
      >
        {name}
        <ChevronDownIcon aria-hidden className="size-4 shrink-0" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        <DropdownMenuRadioGroup value={current} onValueChange={(value) => onSort(value === 'relevance' ? undefined : (value as MarketSort))}>
          {choices.map((value) => (
            <DropdownMenuRadioItem key={value} value={value} closeOnClick className="min-h-11">
              {t(`market.page.sort.${value}`)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
