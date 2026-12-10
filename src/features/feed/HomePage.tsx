import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { useBreakpoint, useThreeColumns } from '@/app/useBreakpoint'
import { useScrollToTopOnPosted } from '@/features/composer/posted'
import { ComposerCard } from './ComposerCard'
import { FeedControls } from './FeedControls'
import { LiveRow } from './LiveRow'
import { NewMemberCard } from './NewMemberCard'
import { readParams } from './params'
import { PostFeed } from './PostFeed'

/**
 * The home screen's feed column (SPEC §6.3, NETWORK §3). `?tab=` and `?filter=` hold its state. The side columns come
 * from the route's handle; without them (below 1120 px) Live this week is the one-line row.
 */
export function HomePage() {
  const { t } = useTranslation()
  const [search] = useSearchParams()
  const { tab, filter } = readParams(search)
  const phone = useBreakpoint() === 'phone'
  const columns = useThreeColumns() && !phone
  useScrollToTopOnPosted()
  const controls = <FeedControls tab={tab} filter={filter} />
  return (
    <>
      <title>{`${t('feed.title')} | ${t('app.name')}`}</title>
      <h1 className="sr-only">{t('feed.title')}</h1>
      {phone ? (
        <>
          {/* The tabs and the row run edge to edge, right under the top bar. */}
          <div className="-mx-2.5 -mt-3">
            {controls}
            <LiveRow />
          </div>
          <NewMemberCard layout="inline" />
        </>
      ) : (
        <>
          <ComposerCard />
          {columns ? null : <NewMemberCard layout="inline" />}
          {columns ? null : <LiveRow />}
          {controls}
        </>
      )}
      <PostFeed key={`${tab}:${filter}`} tab={tab} filter={filter} />
    </>
  )
}
