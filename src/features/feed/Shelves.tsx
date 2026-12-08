import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { liveTiles } from '@shared/rules/feed.ts'
import { useBreakpoint } from '@/app/useBreakpoint'
import { ErrorState, OfflineState } from '@/components/DataStates'
import { Card } from '@/components/ui/card'
import { useFeed } from '@/data'
import type { FeedTab, Post } from '@/data/types'
import type { PromptPost } from '@/features/post-card/types'
import { useIsDesktop, useNewPosts } from './feed-state'
import { PromptItem, RowItem, TileItem } from './FeedItems'
import { EmptyNotice, FeedSkeleton, LoadMore, NewPostsPill, Shelf, ShelfRow } from './FeedParts'
import { homeHref } from './params'

const LIVE_DAYS = 7
const isPrompt = (post: Post): post is PromptPost => post.type === 'prompt'

/** `filter=all`: Live this week, New prompts, Latest posts. An empty shelf is hidden (CLEAN-PASS §4). */
export function Shelves({ tab }: { tab: FeedTab }) {
  const { t } = useTranslation()
  const desktop = useIsDesktop()
  const phone = useBreakpoint() === 'phone'
  const all = useFeed(tab, 'all')
  const prompts = useFeed(tab, 'prompts')
  const projects = useFeed(tab, 'projects')
  const feeds = [all, prompts, projects]
  const held = useNewPosts(all.data)
  const latestHeading = useRef<HTMLHeadingElement>(null)

  const maxTiles = desktop ? 3 : 10
  const [now] = useState(() => new Date())
  const tiles = liveTiles(held.visible(projects.data), now, { days: LIVE_DAYS, max: maxTiles })

  // The week's projects can run past the first page (several posts of one repo, or repos with no live URL).
  const oldest = projects.data?.at(-1)
  const moreThisWeek =
    projects.hasMore &&
    tiles.length < maxTiles &&
    oldest !== undefined &&
    Date.parse(oldest.createdAt) >= now.getTime() - LIVE_DAYS * 86_400_000
  const projectCount = projects.data?.length
  const loadProjects = projects.loadMore
  // Once per list length: a failed page is not asked for again in a loop.
  const askedAt = useRef<number>(undefined)
  useEffect(() => {
    if (!moreThisWeek || askedAt.current === projectCount) return
    askedAt.current = projectCount
    loadProjects()
  }, [moreThisWeek, projectCount, loadProjects])

  if (feeds.some((feed) => feed.status === 'offline')) return <OfflineState />
  if (feeds.some((feed) => feed.status === 'loading')) return <FeedSkeleton />
  const retry = () => feeds.filter((feed) => feed.status === 'error').forEach((feed) => feed.refetch())
  if (all.status === 'error') return <ErrorState onRetry={retry} />

  const newPrompts = held.visible(prompts.data).filter(isPrompt).slice(0, desktop ? 3 : 6)
  const shown = new Set(newPrompts.map((post) => post.id))
  const rows = held.visible(all.data).filter((post) => !shown.has(post.id))
  const empty = !tiles.length && !newPrompts.length && !rows.length && !held.count && !all.hasMore

  // The pill goes away when used, so focus moves on to the list it filled.
  const reveal = () => {
    flushSync(() => held.reveal(all.data, prompts.data, projects.data))
    latestHeading.current?.focus({ preventScroll: true })
  }

  return (
    <>
      {feeds.some((feed) => feed.status === 'error') ? <ErrorState onRetry={retry} /> : null}
      <EmptyNotice tab={tab} filter="all" empty={empty} />
      {tiles.length ? (
        <Shelf title={t('feed.shelf.live')} viewAll={homeHref(tab, 'projects')}>
          <ShelfRow>
            {tiles.map(({ post, repo }) => (
              <li key={post.id} className="flex w-[264px] shrink-0 lg:w-auto lg:min-w-0">
                <TileItem post={post} repo={repo} className="flex-1" />
              </li>
            ))}
          </ShelfRow>
        </Shelf>
      ) : null}
      {newPrompts.length ? (
        <Shelf title={t('feed.shelf.prompts')} viewAll={homeHref(tab, 'prompts')}>
          <ShelfRow>
            {newPrompts.map((post) => (
              <li key={post.id} className="flex w-[316px] shrink-0 lg:w-auto lg:min-w-0">
                <PromptItem post={post} clamp={phone ? 3 : 5} className="flex-1" />
              </li>
            ))}
          </ShelfRow>
        </Shelf>
      ) : null}
      <NewPostsPill count={held.count} onReveal={reveal} />
      {rows.length ? (
        <Shelf title={t('feed.shelf.latest')} headingRef={latestHeading}>
          <Card className="overflow-hidden p-0">
            <ul className="grid grid-cols-1 min-[760px]:grid-cols-2">
              {rows.map((post) => (
                <li
                  key={post.id}
                  className="min-w-0 border-t border-line first:border-t-0 min-[760px]:even:border-s min-[760px]:[&:nth-child(2)]:border-t-0"
                >
                  <RowItem post={post} />
                </li>
              ))}
            </ul>
          </Card>
        </Shelf>
      ) : null}
      <LoadMore feed={all} />
    </>
  )
}
