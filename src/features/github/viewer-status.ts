// Where a GitHub proxy read of the code viewer is (SPEC §6.5.4; Review focus 4).
import { useOnline, type ApiClientError } from '@/data'

export type ProxyStatus = 'ready' | 'loading' | 'offline' | 'rate-limited' | 'not-found' | 'error'

interface ProxyQuery {
  data: unknown
  error: ApiClientError | null
  fetchStatus: 'fetching' | 'paused' | 'idle'
}

/** Where a proxy read is. A query that cannot run offline waits (`paused`) with no error: that is `offline`. */
export function useProxyStatus(query: ProxyQuery): ProxyStatus {
  const online = useOnline()
  if (query.data !== undefined) return 'ready'
  const code = query.error?.code
  if (code === 'not_found') return 'not-found'
  if (code === 'rate_limited') return 'rate-limited'
  if (query.fetchStatus === 'paused' || !online) return 'offline'
  if (code) return 'error'
  return 'loading'
}
