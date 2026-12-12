import { useLocation } from 'react-router'
import { usePrefetchFeed } from '@/data'
import { readParams } from './params'

/**
 * Renders nothing. While the session is read, on the home screen, it starts the first feed page for the tab and filter
 * in the address, so the page is already on its way when the session answers (SPEC §10.2, `usePrefetchFeed`).
 */
export function FeedPrefetch() {
  const { pathname, search } = useLocation()
  const { tab, filter } = readParams(new URLSearchParams(search))
  return pathname === '/' ? <Prefetch tab={tab} filter={filter} /> : null
}

function Prefetch({ tab, filter }: ReturnType<typeof readParams>) {
  usePrefetchFeed(tab, filter)
  return null
}
