import { useState } from 'react'
import { useSocialProviders } from '@/data'

/**
 * The provider buttons of a screen with a form: what to show, and where. Once the list has failed on this screen they
 * go under the form, with a way to ask again, so that nothing the person is about to tap moves.
 */
export function useProviderButtons() {
  const { data, status, refetch } = useSocialProviders()
  const failed = status === 'error' || status === 'offline'
  const [below, setBelow] = useState(failed)
  if (failed && !below) setBelow(true)
  return { below, providers: data ?? [], loading: status === 'loading', onRetry: failed ? refetch : undefined }
}
