import type { FeedFilter, FeedTab } from '@/data/types'

export const TABS: FeedTab[] = ['everyone', 'friends']
export const FILTERS: FeedFilter[] = ['all', 'prompts', 'projects']

/** `?tab=` and `?filter=`; anything else is the default (SPEC §6.1). */
export function readParams(search: URLSearchParams): { tab: FeedTab; filter: FeedFilter } {
  return {
    tab: TABS.find((v) => v === search.get('tab')) ?? 'everyone',
    filter: FILTERS.find((v) => v === search.get('filter')) ?? 'all',
  }
}

/** The home screen's URL, leaving the defaults out. */
export function homeHref(tab: FeedTab, filter: FeedFilter): string {
  const search = new URLSearchParams()
  if (tab !== 'everyone') search.set('tab', tab)
  if (filter !== 'all') search.set('filter', filter)
  const query = search.toString()
  return query ? `/?${query}` : '/'
}
