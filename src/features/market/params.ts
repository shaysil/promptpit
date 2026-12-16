// The market page's state is its address (MK-spec §5): `?q=&category=&tag=&sort=&tab=`. Every value is checked here, so a
// hand-edited address falls back to the defaults and never reaches the server as a 400.
import type { MarketQuery, MarketSort, MarketTab } from '@shared/market-api.ts'
import { LISTING_CATEGORIES, MARKET, normalizeTag } from '@shared/rules/market.ts'

export type MarketParams = Pick<MarketQuery, 'q' | 'category' | 'tag' | 'sort' | 'tab'>

export const SORTS: readonly MarketSort[] = ['newest', 'saved', 'used', 'rated']
export const TABS: readonly MarketTab[] = ['all', 'saved', 'mine']
// eslint-disable-next-line no-control-regex -- the point is to drop control characters
const CONTROL = /[\u0000-\u001F\u007F-\u009F]/g

/** The text of the search box as the server takes it: no control characters, trimmed, at most `MARKET.qMax` code points. */
export function cleanQuery(raw: string): string | undefined {
  const q = Array.from(raw.replace(CONTROL, '').trim()).slice(0, MARKET.qMax).join('').trim()
  return q || undefined
}

export function parseMarketParams(search: string | URLSearchParams): MarketParams {
  const params = typeof search === 'string' ? new URLSearchParams(search) : search
  const q = cleanQuery(params.get('q') ?? '')
  const category = LISTING_CATEGORIES.find((c) => c === params.get('category'))
  const tag = normalizeTag(params.get('tag') ?? '') ?? undefined
  const sort = SORTS.find((s) => s === params.get('sort'))
  const tab = TABS.find((v) => v === params.get('tab')) ?? 'all'
  return { ...(q ? { q } : {}), ...(category ? { category } : {}), ...(tag ? { tag } : {}), ...(sort ? { sort } : {}), tab }
}

/** The address of a state, leaving the defaults (the All tab, no sort) out. */
export function marketHref(p: Partial<MarketParams>): string {
  const search = new URLSearchParams()
  if (p.q) search.set('q', p.q)
  if (p.category) search.set('category', p.category)
  if (p.tag) search.set('tag', p.tag)
  if (p.sort) search.set('sort', p.sort)
  if (p.tab && p.tab !== 'all') search.set('tab', p.tab)
  const text = search.toString()
  return text ? `/market?${text}` : '/market'
}
