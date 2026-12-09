import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { useScrollToTopOnPosted } from '@/features/composer/posted'
import { FeedControls } from './FeedControls'
import { FilteredGrid } from './FilteredGrid'
import { readParams } from './params'
import { Shelves } from './Shelves'

/** The home screen, "Shelves" (SPEC §6.3). `?tab=` and `?filter=` hold its state. */
export function HomePage() {
  const { t } = useTranslation()
  const [search] = useSearchParams()
  const { tab, filter } = readParams(search)
  useScrollToTopOnPosted()
  return (
    // On phones the first row sits closer to the top bar, so the first shelf heading starts by 120 px.
    <div className="max-sm:-mt-2">
      <title>{`${t('feed.title')} | ${t('app.name')}`}</title>
      <h1 className="sr-only">{t('feed.title')}</h1>
      <FeedControls tab={tab} filter={filter} />
      {filter === 'all' ? (
        <Shelves key={tab} tab={tab} />
      ) : (
        <FilteredGrid key={`${tab}:${filter}`} tab={tab} filter={filter} />
      )}
    </div>
  )
}
