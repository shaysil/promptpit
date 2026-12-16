// Kept apart from media.ts (the upload code), which loads lazily, because the drafts repository needs it at once (SPEC §10.2).
import { DATA_ROUTES } from '@shared/data-api.ts'

/**
 * Whether a media id is still there for its owner (a draft keeps ids, and the server sweeps old unattached rows): a HEAD of
 * the read route that is not followed (the 302 goes to the bucket). `undefined` when that cannot be told (offline, a server
 * error): the draft then keeps the id.
 */
export function mediaExists(fetchImpl?: typeof fetch) {
  return async (mediaId: string): Promise<boolean | undefined> => {
    try {
      const send = fetchImpl ?? fetch
      const response = await send(new URL(DATA_ROUTES.media(mediaId), window.location.origin).href, {
        method: 'HEAD',
        redirect: 'manual',
        credentials: 'same-origin',
      })
      if (response.status === 404) return false
      // 302 (a redirect that is not followed shows as status 0 `opaqueredirect` in a browser) means the image exists.
      if (response.status === 302 || response.type === 'opaqueredirect' || response.ok) return true
      return undefined
    } catch {
      return undefined
    }
  }
}
