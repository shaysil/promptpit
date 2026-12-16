import { useTranslation } from 'react-i18next'
import type { ListingCategory } from '@shared/domain/types.ts'
import { LISTING_CATEGORIES } from '@shared/rules/market.ts'
import { cn } from '@/lib/utils'

const CHIP = 'hit-area relative flex h-9 shrink-0 items-center rounded-pill border px-4 text-label text-ink transition-colors hover:bg-surface'
const ON = 'border-ink bg-surface font-semibold ring-1 ring-inset ring-ink'
const OFF = 'border-line-strong bg-bg font-medium'

/**
 * "All" and the eight categories (MK-spec §5): one row that scrolls sideways on phones, so the page itself never does. Pressing the
 * chosen one again takes the filter off. The chosen chip is neutral (an ink ring): the one violet button of a view is not a filter.
 */
export function CategoryChips({ category, onSelect }: { category: ListingCategory | undefined; onSelect(category: ListingCategory | undefined): void }) {
  const { t } = useTranslation()
  return (
    <div
      role="group"
      aria-label={t('market.page.categories')}
      className="-mx-1 flex gap-2 overflow-x-auto overscroll-x-contain px-1 py-1 max-sm:-mx-2.5 max-sm:px-2.5"
    >
      <button type="button" aria-pressed={category === undefined} onClick={() => onSelect(undefined)} className={cn(CHIP, category === undefined ? ON : OFF)}>
        {t('market.page.allCategories')}
      </button>
      {LISTING_CATEGORIES.map((id) => (
        <button key={id} type="button" aria-pressed={category === id} onClick={() => onSelect(category === id ? undefined : id)} className={cn(CHIP, category === id ? ON : OFF)}>
          {t(`market.category.${id}`)}
        </button>
      ))}
    </div>
  )
}
