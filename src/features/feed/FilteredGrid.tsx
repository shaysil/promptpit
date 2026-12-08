import { ErrorState, OfflineState } from '@/components/DataStates'
import { useFeed } from '@/data'
import type { FeedTab } from '@/data/types'
import { useNewPosts } from './feed-state'
import { PromptItem, TileItem } from './FeedItems'
import { EmptyNotice, FeedSkeleton, LoadMore, NewPostsPill } from './FeedParts'

/** `filter=prompts` is a grid of prompt cards, `filter=projects` of large tiles (CLEAN-PASS §4). */
export function FilteredGrid({ tab, filter }: { tab: FeedTab; filter: 'prompts' | 'projects' }) {
  const feed = useFeed(tab, filter)
  const held = useNewPosts(feed.data)

  if (feed.status === 'offline') return <OfflineState />
  if (feed.status === 'loading') return <FeedSkeleton />
  if (feed.status === 'error') return <ErrorState onRetry={feed.refetch} />

  const items = held.visible(feed.data).flatMap((post) => {
    if (filter === 'prompts') {
      return post.type === 'prompt' ? [{ id: post.id, node: <PromptItem post={post} clamp={5} className="flex-1" /> }] : []
    }
    return (post.type === 'link' || post.type === 'prompt') && post.repo
      ? [{ id: post.id, node: <TileItem post={post} repo={post.repo} className="flex-1" /> }]
      : []
  })

  return (
    <>
      <NewPostsPill count={held.count} onReveal={() => held.reveal(feed.data)} />
      <EmptyNotice tab={tab} filter={filter} empty={!items.length && !held.count && !feed.hasMore} />
      <ul className="grid grid-cols-1 gap-4 pt-3 sm:grid-cols-2 sm:pt-0 lg:grid-cols-3">
        {items.map(({ id, node }) => (
          <li key={id} className="flex min-w-0">
            {node}
          </li>
        ))}
      </ul>
      <LoadMore feed={feed} />
    </>
  )
}
