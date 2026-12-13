import { useRef } from 'react'
import { flushSync } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { ErrorState, OfflineState } from '@/components/DataStates'
import { useFeed } from '@/data'
import type { FeedFilter, FeedTab } from '@/data/types'
import { PostCard } from '@/features/post-card/PostCard'
import { EmptyNotice, FeedSkeleton, LoadMore, NewPostsPill, WithPit } from './FeedParts'
import { useNewPosts } from './feed-state'

/** One post card each, newest first, 10 at a time (SPEC §6.3). Give it a key per tab and filter. */
export function PostFeed({ tab, filter }: { tab: FeedTab; filter: FeedFilter }) {
  const { t } = useTranslation()
  const feed = useFeed(tab, filter)
  const held = useNewPosts(feed.data)
  const list = useRef<HTMLUListElement>(null)

  if (feed.status === 'offline') {
    return (
      <WithPit>
        <OfflineState mascot="offline" onRetry={feed.refetch} />
      </WithPit>
    )
  }
  if (feed.status === 'loading') {
    // The card waits: an empty state with its own Pit may arrive in this place.
    return (
      <WithPit>
        <FeedSkeleton />
      </WithPit>
    )
  }
  if (feed.status === 'error') {
    return (
      <WithPit>
        <ErrorState mascot="error" onRetry={feed.refetch} />
      </WithPit>
    )
  }

  const posts = held.visible(feed.data)
  // The pill goes away when used, and a deleted card takes its menu with it: focus moves on to the list.
  const focusList = () => list.current?.focus({ preventScroll: true })
  const reveal = () => {
    flushSync(held.reveal)
    focusList()
  }

  return (
    <>
      <NewPostsPill count={held.count} onReveal={reveal} />
      <EmptyNotice tab={tab} filter={filter} empty={!posts.length && !held.count && !feed.hasMore} />
      {posts.length ? (
        // On phones the cards are full-bleed: they reach past the page's 10 px gutter (AppLayout).
        <ul
          ref={list}
          tabIndex={-1}
          aria-label={t('feed.postsLabel')}
          className="flex flex-col gap-3 outline-none max-sm:-mx-2.5 max-sm:mt-2 max-sm:gap-2"
        >
          {posts.map((post, index) => (
            <li key={post.id} className="min-w-0">
              <PostCard post={post} eager={index === 0} onDeleted={focusList} />
            </li>
          ))}
        </ul>
      ) : null}
      <LoadMore feed={feed} />
    </>
  )
}
