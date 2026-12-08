import { useEffect, useId, useRef, type ReactNode, type Ref } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { ErrorState } from '@/components/DataStates'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useCurrentUser, useFriends, type PagedState } from '@/data'
import type { FeedFilter, FeedTab } from '@/data/types'
import { homeHref } from './params'

const LINK = 'inline-flex h-11 min-w-11 items-center justify-center text-label text-brand-text'

interface ShelfProps {
  title: string
  viewAll?: string
  /** Makes the heading a place focus can be sent to. */
  headingRef?: Ref<HTMLHeadingElement>
  children: ReactNode
}

export function Shelf({ title, viewAll, headingRef, children }: ShelfProps) {
  const { t } = useTranslation()
  const id = useId()
  return (
    <section aria-labelledby={id} className="sm:mb-3">
      <div className="flex h-11 items-center justify-between gap-2">
        <h2 id={id} ref={headingRef} tabIndex={headingRef ? -1 : undefined} className="text-heading">
          {title}
        </h2>
        {viewAll ? (
          <Link to={viewAll} aria-label={t('feed.viewAllOf', { shelf: title })} className={LINK}>
            {t('feed.viewAll')}
          </Link>
        ) : null}
      </div>
      {children}
    </section>
  )
}

/** One row of 3 on desktop; below 1024 px it scrolls sideways, from the inline-start edge, to the screen's edges. */
export function ShelfRow({ children }: { children: ReactNode }) {
  return (
    <ul className="relative -mx-2.5 flex scroll-px-2.5 gap-3 overflow-x-auto px-2.5 pt-0.5 pb-3 [scrollbar-width:none] sm:-mx-4 sm:scroll-px-4 sm:px-4 lg:mx-0 lg:grid lg:grid-cols-3 lg:gap-4 lg:overflow-visible lg:px-0 lg:pb-1">
      {children}
    </ul>
  )
}

export function NewPostsPill({ count, onReveal }: { count: number; onReveal: () => void }) {
  const { t } = useTranslation()
  return (
    <div aria-live="polite" className="flex justify-center">
      {count ? (
        <Button variant="secondary" className="my-1" onClick={onReveal}>
          {t('feed.newPosts', { count })}
        </Button>
      ) : null}
    </div>
  )
}

export function FeedSkeleton() {
  const { t } = useTranslation()
  return (
    <div role="status" aria-label={t('feed.loading')} className="flex flex-col gap-3 pt-2">
      <Skeleton className="h-6 w-40" />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Skeleton className="h-48 rounded-card" />
        <Skeleton className="h-48 rounded-card max-sm:hidden" />
        <Skeleton className="h-48 rounded-card max-lg:hidden" />
      </div>
      <Skeleton className="h-6 w-40" />
      <Skeleton className="h-52 rounded-card" />
    </div>
  )
}

/**
 * Loads the next page when the end of the list comes near, once per list length. A failed page is not asked for again
 * by itself: Retry does it.
 */
export function LoadMore({ feed }: { feed: PagedState }) {
  const sentinel = useRef<HTMLDivElement>(null)
  const askedAt = useRef<number>(undefined)
  const load = useRef(feed.loadMore)
  const { hasMore, loadingMore, loadMoreError } = feed
  const length = feed.data?.length ?? 0

  useEffect(() => {
    load.current = feed.loadMore
  })
  useEffect(() => {
    // Once the failure is gone (a reload of the list), the same length may be asked for again.
    if (loadMoreError) askedAt.current = undefined
    const node = sentinel.current
    if (!node || !hasMore || loadingMore) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) {
          askedAt.current = undefined
        } else if (askedAt.current !== length) {
          askedAt.current = length
          load.current()
        }
      },
      { rootMargin: '0px 0px 400px' },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [hasMore, loadingMore, loadMoreError, length])

  if (!hasMore) return null
  if (loadMoreError) return <ErrorState onRetry={feed.loadMore} />
  return (
    <div ref={sentinel} data-testid="load-more" className="min-h-px pt-3">
      {loadingMore ? <Skeleton className="h-24 rounded-card" /> : null}
    </div>
  )
}

function Notice({ text, children }: { text: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-1 px-4 py-8 text-center">
      <p className="text-muted">{text}</p>
      {children}
    </div>
  )
}

function NoResults({ tab, filter }: { tab: FeedTab; filter: FeedFilter }) {
  const { t } = useTranslation()
  if (filter === 'all') return <Notice text={t(tab === 'friends' ? 'feed.empty.friends' : 'feed.empty.all')} />
  return (
    <Notice text={t(`feed.empty.${filter}`)}>
      <Link to={homeHref(tab, 'all')} className={LINK}>
        {t('feed.clearFilter')}
      </Link>
    </Notice>
  )
}

/** The Friends tab: with no friends it says so and links to People, with or without posts of your own. */
function FriendsNotice({ filter, empty }: { filter: FeedFilter; empty: boolean }) {
  const { t } = useTranslation()
  const me = useCurrentUser()
  const friends = useFriends(me?.id ?? '')
  if (friends.status === 'loading') return null
  if (friends.data?.length !== 0) return empty ? <NoResults tab="friends" filter={filter} /> : null
  return (
    <Notice text={t('feed.empty.noFriends')}>
      <Link to="/people" className={LINK}>
        {t('feed.empty.findPeople')}
      </Link>
      {empty && filter !== 'all' ? (
        <Link to={homeHref('friends', 'all')} className={LINK}>
          {t('feed.clearFilter')}
        </Link>
      ) : null}
    </Notice>
  )
}

export function EmptyNotice({ tab, filter, empty }: { tab: FeedTab; filter: FeedFilter; empty: boolean }) {
  if (tab === 'friends') return <FriendsNotice filter={filter} empty={empty} />
  return empty ? <NoResults tab={tab} filter={filter} /> : null
}
