import { useEffect, useMemo, useRef, useState } from 'react'
import { XIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router'
import type { MarketCardWire } from '@shared/market-api.ts'
import { useOverlay } from '@/app/overlay'
import { useBreakpoint } from '@/app/useBreakpoint'
import { EmptyState, ErrorState, OfflineState } from '@/components/DataStates'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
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
  const { overlay, open } = useOverlay()
  const navigate = useNavigate()
  const phone = useBreakpoint() === 'phone'
  // The house pattern (the composer card, the new-member card): the dialog from 640 px, the composer's own screen on phones.
  const compose = () => {
    if (phone) void navigate('/compose')
    else if (overlay?.view !== 'compose') open({ view: 'compose' })
  }
  const create = (
    <Button aria-haspopup={phone ? undefined : 'dialog'} onClick={compose}>
      {t(params.tab === 'mine' ? 'market.page.nothingMine.action' : 'market.page.empty.action')}
    </Button>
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
  const searchField = useRef<HTMLInputElement>(null)
  // The same address again (a chip pressed twice quickly) adds no history entry.
  const go = (next: Partial<MarketParams>, replace = false) => {
    const href = marketHref({ ...params, ...next })
    if (href !== marketHref(params)) void navigate(href, { replace })
  }
  // One polite announcement for each new list, after its first page has settled (paging adds nothing to say).
  const signature = JSON.stringify(query)
  const firstCount = market.status === 'ready' && market.data ? market.data.length : undefined
  const [announced, setAnnounced] = useState<{ signature: string; count: number }>()
  // Set while rendering (React's way to derive state from a change of input), so the text is there with the list.
  if (firstCount !== undefined && announced?.signature !== signature) setAnnounced({ signature, count: firstCount })
  const announcement = announced?.signature === signature ? (announced.count ? t('market.page.resultsShown', { count: announced.count }) : t('market.page.resultsNone')) : ''
  const filtered = Boolean(params.q || params.category || params.tag)

  let list
  if (market.status === 'offline') list = <OfflineState mascot="offline" onRetry={market.refetch} />
  else if (market.status === 'error') list = <ErrorState mascot="error" onRetry={market.refetch} />
  else if (market.status === 'loading' || !market.data) list = <Loading />
  else if (!market.data.length && !market.hasMore) list = <Nothing params={params} filtered={filtered} clear={() => {
    go({ q: undefined, category: undefined, tag: undefined, sort: undefined })
    // The button goes away with the empty list: focus goes to the search, where a new try starts.
    searchField.current?.focus()
  }} />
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
      <MarketSearch q={params.q} onSearch={(q) => go({ q }, true)} inputRef={searchField} />
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>
      <CategoryChips category={params.category} onSelect={(category) => go({ category })} />
      {params.tag ? (
        <div className="flex max-sm:px-1.5">
          <button
            type="button"
            aria-label={t('market.page.tagFilterRemove', { tag: isolate(params.tag) })}
            onClick={() => {
              go({ tag: undefined })
              searchField.current?.focus()
            }}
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
