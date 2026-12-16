import { useEffect, useMemo, useRef } from 'react'
import { XIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate } from 'react-router'
import type { MarketCardWire } from '@shared/market-api.ts'
import { EmptyState, ErrorState, OfflineState } from '@/components/DataStates'
import { PageHeader } from '@/components/PageHeader'
import { Button, buttonVariants } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useMarket, type CursorPagedState } from '@/data/market-hooks'
import { isolate } from '@/lib/bidi'
import { CategoryChips } from './CategoryChips'
import { ListingCard } from './ListingCard'
import { MarketSearch } from './MarketSearch'
import { MarketViewTabs } from './MarketViewTabs'
import { SortMenu } from './SortMenu'
import { marketHref, parseMarketParams, type MarketParams } from './params'

const LIST = 'm-0 flex list-none flex-col gap-3 p-0 max-sm:gap-2'

function Loading() {
  const { t } = useTranslation()
  return (
    <div role="status" aria-label={t('market.page.loading')} className="flex flex-col gap-3 max-sm:-mx-2.5 max-sm:gap-2">
      <div aria-hidden className="flex flex-col gap-3 max-sm:gap-2">
        {[0, 1, 2].map((n) => (
          <Skeleton key={n} className="h-44 rounded-card max-sm:rounded-none" />
        ))}
      </div>
    </div>
  )
}

/** Loads the next page when the end of the list comes near, once per list length; a failed page waits for Retry. */
function MoreOnScroll({ market }: { market: CursorPagedState<MarketCardWire> }) {
  const sentinel = useRef<HTMLDivElement>(null)
  const askedAt = useRef<number>(undefined)
  const load = useRef(market.loadMore)
  const { hasMore, loadingMore, loadMoreError } = market
  const length = market.data?.length ?? 0
  useEffect(() => {
    load.current = market.loadMore
  })
  useEffect(() => {
    if (loadMoreError) askedAt.current = undefined
    const node = sentinel.current
    if (!node || !hasMore || loadingMore) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) askedAt.current = undefined
        else if (askedAt.current !== length) {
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
  if (loadMoreError) return <ErrorState onRetry={market.loadMore} />
  return (
    <div ref={sentinel} data-testid="load-more" className="min-h-px max-sm:-mx-2.5">
      {loadingMore ? <Skeleton aria-hidden className="h-44 rounded-card max-sm:rounded-none" /> : null}
    </div>
  )
}

function Nothing({ params, filtered, clear }: { params: MarketParams; filtered: boolean; clear: () => void }) {
  const { t } = useTranslation()
  const create = (
    <Link to="/compose" className={buttonVariants()}>
      {t(params.tab === 'mine' ? 'market.page.nothingMine.action' : 'market.page.empty.action')}
    </Link>
  )
  if (filtered) {
    return (
      <EmptyState
        mascot="lost"
        title={t('market.page.noResults.title')}
        hint={t('market.page.noResults.hint')}
        action={
          <Button variant="secondary" onClick={clear}>
            {t('market.page.noResults.clear')}
          </Button>
        }
      />
    )
  }
  if (params.tab === 'saved') return <EmptyState mascot="rest" title={t('market.page.nothingSaved.title')} hint={t('market.page.nothingSaved.hint')} />
  if (params.tab === 'mine') return <EmptyState mascot="wave" title={t('market.page.nothingMine.title')} hint={t('market.page.nothingMine.hint')} action={create} />
  return <EmptyState mascot="wave" title={t('market.page.empty.title')} hint={t('market.page.empty.hint')} action={create} />
}

/**
 * `/market` (MK-spec §5): search, categories, sort, the All | Saved | My listings tabs and the listings, 10 at a time on scroll.
 * The address is the state (`parseMarketParams`, `marketHref`): every choice is a deep link, and Back undoes it.
 */
export function MarketPage() {
  const { t } = useTranslation()
  const { search } = useLocation()
  const navigate = useNavigate()
  const params = useMemo(() => parseMarketParams(search), [search])
  const query = useMemo(
    () => ({ ...(params.q ? { q: params.q } : {}), ...(params.category ? { category: params.category } : {}), ...(params.tag ? { tag: params.tag } : {}), ...(params.sort ? { sort: params.sort } : {}), tab: params.tab }),
    [params],
  )
  const market = useMarket(query)
  const go = (next: Partial<MarketParams>, replace = false) => void navigate(marketHref({ ...params, ...next }), { replace })
  const filtered = Boolean(params.q || params.category || params.tag)

  let list
  if (market.status === 'offline') list = <OfflineState mascot="offline" onRetry={market.refetch} />
  else if (market.status === 'error') list = <ErrorState mascot="error" onRetry={market.refetch} />
  else if (market.status === 'loading' || !market.data) list = <Loading />
  else if (!market.data.length && !market.hasMore) list = <Nothing params={params} filtered={filtered} clear={() => go({ q: undefined, category: undefined, tag: undefined, sort: undefined })} />
  else {
    list = (
      <>
        <ul aria-label={t('market.page.listLabel')} className={`${LIST} max-sm:mt-0`}>
          {market.data.map((card) => (
            <li key={card.postId} className="min-w-0">
              <ListingCard card={card} />
            </li>
          ))}
        </ul>
        <MoreOnScroll market={market} />
      </>
    )
  }

  return (
    <div data-slot="market" className="mx-auto flex w-full max-w-[760px] flex-col gap-4 max-sm:gap-3">
      <div className="max-sm:px-1.5">
        <PageHeader title={t('market.title')} placeholder={false} />
      </div>
      <MarketSearch q={params.q} onSearch={(q) => go({ q }, true)} />
      <CategoryChips category={params.category} onSelect={(category) => go({ category })} />
      {params.tag ? (
        <div className="flex max-sm:px-1.5">
          <button
            type="button"
            aria-label={t('market.page.removeTagFilter', { tag: isolate(params.tag) })}
            onClick={() => go({ tag: undefined })}
            className="hit-area relative flex h-8 items-center gap-1.5 rounded-pill border border-line-strong ps-3 pe-2 text-small text-ink hover:bg-surface"
          >
            <span>{t('market.page.tagFilter', { tag: isolate(params.tag) })}</span>
            <XIcon aria-hidden className="size-4" />
          </button>
        </div>
      ) : null}
      <MarketViewTabs
        tab={params.tab}
        onTab={(tab) => go({ tab })}
        aside={<SortMenu sort={params.sort} searching={Boolean(params.q)} onSort={(sort) => go({ sort })} />}
      >
        {list}
      </MarketViewTabs>
    </div>
  )
}
