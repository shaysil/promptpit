import { useLayoutEffect, useEffect, useRef, type ReactNode } from 'react'
import { ArrowUpIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { EmptyState, ErrorState } from '@/components/DataStates'
import { Button, buttonVariants } from '@/components/ui/button'
import { useCurrentUser, useFriends, type PagedState } from '@/data'
import { PostCardSkeleton } from '@/features/post-card/PostCard'
import type { FeedFilter, FeedTab } from '@/data/types'
import { markFeedPit } from './feed-pit'
import { homeHref } from './params'

const LINK = 'inline-flex h-11 min-w-11 items-center justify-center text-label text-brand-text'

/** Only when the poll found new posts: scrolls to the top and shows them (NETWORK §3). */
export function NewPostsPill({ count, onReveal }: { count: number; onReveal: () => void }) {
  const { t } = useTranslation()
  return (
    <div aria-live="polite" className="flex justify-center">
      {count ? (
        <Button className="shadow-card max-sm:mt-2 sm:mb-3" onClick={onReveal}>
          <ArrowUpIcon aria-hidden className="size-4" />
          {t('feed.newPosts', { count })}
        </Button>
      ) : null}
    </div>
  )
}

export function FeedSkeleton() {
  const { t } = useTranslation()
  return (
    <div role="status" aria-label={t('feed.loading')} className="max-sm:-mx-2.5 max-sm:mt-2">
      {/* The one status above speaks for the cards. */}
      <div aria-hidden className="flex flex-col gap-3 max-sm:gap-2">
        <PostCardSkeleton />
        <PostCardSkeleton />
        <PostCardSkeleton />
      </div>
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
    <div ref={sentinel} data-testid="load-more" className="min-h-px pt-3 max-sm:-mx-2.5 max-sm:pt-2">
      {loadingMore ? <PostCardSkeleton /> : null}
    </div>
  )
}

/** Says a Pit is on screen, or one may be about to arrive, while its children are (the new-member card steps aside: never two Pit on a screen). */
export function WithPit({ children }: { children: ReactNode }) {
  useLayoutEffect(() => markFeedPit(), [])
  return children
}

/** Clear filter is a secondary button under Pit (MASCOT.md §3). */
function ClearFilter({ tab }: { tab: FeedTab }) {
  const { t } = useTranslation()
  return (
    <Link to={homeHref(tab, 'all')} className={buttonVariants({ variant: 'secondary' })}>
      {t('feed.clearFilter')}
    </Link>
  )
}

/** Nothing to show for this tab and filter. Pit waves, except on the plain Everyone tab (no table row for it). */
function NoResults({ tab, filter }: { tab: FeedTab; filter: FeedFilter }) {
  const { t } = useTranslation()
  if (filter === 'all') {
    if (tab === 'friends') {
      return (
        <WithPit>
          <EmptyState mascot="wave" title={t('feed.empty.friends')} />
        </WithPit>
      )
    }
    return <EmptyState title={t('feed.empty.all')} />
  }
  return (
    <WithPit>
      <EmptyState mascot="wave" title={t(`feed.empty.${filter}`)} action={<ClearFilter tab={tab} />} />
    </WithPit>
  )
}

/** The Friends tab: with no friends it says so and links to People, with or without posts of your own. */
function FriendsNotice({ filter, empty }: { filter: FeedFilter; empty: boolean }) {
  const { t } = useTranslation()
  const me = useCurrentUser()
  const friends = useFriends(me?.id ?? '')
  if (friends.status === 'loading') return <WithPit>{null}</WithPit>
  if (friends.data?.length !== 0) return empty ? <NoResults tab="friends" filter={filter} /> : null
  // With posts of your own below, it is a plain line over them: Pit is gone once a list has content (MASCOT.md §1).
  if (!empty) {
    return (
      <EmptyState
        title={t('feed.empty.noFriends')}
        action={
          <Link to="/people" className={LINK}>
            {t('feed.empty.findPeople')}
          </Link>
        }
      />
    )
  }
  return (
    <WithPit>
      <EmptyState
        mascot="wave"
        title={t('feed.empty.noFriends')}
        hint={t('feed.empty.noFriendsHint')}
        action={
          <>
            <Link to="/people" className={buttonVariants()}>
              {t('feed.empty.findPeople')}
            </Link>
            {filter !== 'all' ? <ClearFilter tab="friends" /> : null}
          </>
        }
      />
    </WithPit>
  )
}

export function EmptyNotice({ tab, filter, empty }: { tab: FeedTab; filter: FeedFilter; empty: boolean }) {
  if (tab === 'friends') return <FriendsNotice filter={filter} empty={empty} />
  return empty ? <NoResults tab={tab} filter={filter} /> : null
}
