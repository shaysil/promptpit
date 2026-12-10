import { useSocialProviders } from '@/data'

/**
 * The provider buttons of a screen with a form: what to show under it. Once the list has failed, a way to ask again
 * takes their place.
 */
export function useProviderButtons() {
  const { data, status, refetch } = useSocialProviders()
  const failed = status === 'error' || status === 'offline'
  return { providers: data ?? [], loading: status === 'loading', onRetry: failed ? refetch : undefined }
}
