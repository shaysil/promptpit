// GET /api/data/link-preview?url (SPEC §6.6, §8.5): the LinkPreview card of a non-GitHub, non-video link. Mounted in the
// data router (PLAN M6, 2026-12-11), session required before anything is fetched. The page is fetched with safeFetch
// (http(s) only, public addresses only, <= 3 re-validated redirects, 5 s, about 1 MB, only up to </head>, text/html
// only, no cookies) and parsed by extractPreview. A page that is not HTML gets the minimal preview { url, fetchedAt }.
// Answers are cached for a day (private, plus a per-process LRU with a byte budget); failures are never cached.
import { z } from 'zod'
import type { LinkPreviewResponse } from '../../shared/api.ts'
import { httpUrl, isVideoHost } from '../../shared/domain/schemas.ts'
import { parseGitHubRepoUrl } from '../../shared/rules/github.ts'
import { requireSession } from '../_auth/session.ts'
import { createLru } from '../_lib/cache.ts'
import { apiError, InvalidInputError, json, parseQuery } from '../_lib/http.ts'
import { extractPreview, minimalPreview } from '../_lib/og.ts'
import { BlockedUrlError, SafeFetchError, safeFetch } from '../_lib/safe-fetch.ts'
import type { Route } from '../_data/router.ts'
import type { RouteDeps } from '../_data/routes/deps.ts'

const MAX_AGE = 86_400
const CACHE_ENTRIES = 1000
const CACHE_BYTES = 4 * 1024 * 1024

const querySchema = z.object({ url: httpUrl.refine((value) => value.length <= 2048, { message: 'invalid_url' }) })

/** GitHub repositories and YouTube/Vimeo videos have their own cards (SPEC §6.4, §6.5, §6.6). */
const hasOwnCard = (url: string): boolean =>
  parseGitHubRepoUrl(url) !== null || isVideoHost('youtube', url) || isVideoHost('vimeo', url)

/** The page did not give a usable answer (network, timeout, too many redirects, an error status). Not cached. */
class UpstreamError extends Error {}

async function fetchPreview(target: string): Promise<LinkPreviewResponse> {
  try {
    const response = await safeFetch(target, { requireHtml: true, stopAfter: '</head>' })
    if (response.status < 200 || response.status > 299) throw new UpstreamError()
    return await extractPreview(response.body, response.finalUrl)
  } catch (error) {
    if (error instanceof SafeFetchError && error.reason === 'not_html') return minimalPreview(target)
    if (error instanceof BlockedUrlError || error instanceof UpstreamError) throw error
    if (error instanceof SafeFetchError) throw new UpstreamError(error.message, { cause: error })
    throw error
  }
}

/** Rough size of a cached preview: its JSON (UTF-16, so two bytes a character). */
const sizeOf = (value: LinkPreviewResponse): number => JSON.stringify(value).length * 2

export function linkPreviewRoutes(deps: RouteDeps): Route[] {
  // Per route set (one per server process in production): previews for a day, and the fetches in flight, so two
  // parallel misses for the same page share one upstream request.
  const cache = createLru<LinkPreviewResponse>(CACHE_ENTRIES, MAX_AGE * 1000, { maxBytes: CACHE_BYTES, sizeOf })
  const inFlight = new Map<string, Promise<LinkPreviewResponse>>()

  const lookup = (target: string): Promise<LinkPreviewResponse> => {
    const cached = cache.get(target)
    if (cached) return Promise.resolve(cached)
    let pending = inFlight.get(target)
    if (!pending) {
      pending = fetchPreview(target)
        .then((preview) => {
          cache.set(target, preview)
          return preview
        })
        .finally(() => inFlight.delete(target))
      inFlight.set(target, pending)
    }
    return pending
  }

  return [
    {
      method: 'GET',
      path: '/link-preview',
      async handler({ request }) {
        await requireSession(request, deps.auth())
        const { url: raw } = parseQuery(request, querySchema)
        const target = new URL(raw).href
        if (hasOwnCard(target)) throw new InvalidInputError('GitHub repositories and videos have their own cards')
        try {
          return json(await lookup(target), { maxAge: MAX_AGE })
        } catch (error) {
          if (error instanceof BlockedUrlError) return apiError('blocked_url', 'This address is not allowed', 400)
          if (error instanceof UpstreamError) return apiError('upstream_error', 'The page did not answer', 502)
          throw error
        }
      },
    },
  ]
}
