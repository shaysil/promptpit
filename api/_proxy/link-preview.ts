// GET /api/data/link-preview?url (SPEC §6.6, §8.5): the LinkPreview card of a non-GitHub, non-video link. Mounted in the
// data router (PLAN M6, 2026-12-11), session required before anything is fetched. The page is fetched with safeFetch
// (http(s) only, public addresses only, <= 3 re-validated redirects, 5 s, about 1 MB, only up to </head>, 2xx and
// text/html only, no cookies) and parsed by extractPreview. A page that is not HTML gets the minimal preview
// { url, fetchedAt }. The preview's `url` is always the address the member pasted (normalized), never the redirect
// target. Answers are cached for a day (private, plus a per-process LRU with a byte budget, keyed without the
// fragment); failures are never cached. With `PP_GITHUB_FIXTURES=1` (local e2e, M6.5) nothing is fetched: the preview is
// built from the hostname.
import { z } from 'zod'
import type { LinkPreviewResponse } from '../../shared/api.ts'
import { httpUrl, linkPreviewSchema } from '../../shared/domain/schemas.ts'
import type { LinkPreview } from '../../shared/domain/types.ts'
import { parseGitHubRepoUrl } from '../../shared/rules/github.ts'
import { parseVideoUrl } from '../../shared/rules/video.ts'
import { requireSession } from '../_auth/session.ts'
import { createCachedLoader } from '../_lib/cache.ts'
import { apiError, InvalidInputError, json, parseQuery } from '../_lib/http.ts'
import { fixtureLinkPreview } from '../_lib/github-fixtures.ts'
import { extractPreview, minimalPreview } from '../_lib/og.ts'
import { BlockedUrlError, SafeFetchError, safeFetch } from '../_lib/safe-fetch.ts'
import type { Route } from '../_data/router.ts'
import type { RouteDeps } from '../_data/routes/deps.ts'
import { usesGitHubFixtures } from './github-repo.ts'

const MAX_AGE = 86_400
const CACHE_ENTRIES = 1000
const CACHE_BYTES = 4 * 1024 * 1024
const MAX_URL = 2048

// The limit applies to the normalized address (percent-encoding can make it longer than what was typed), because that
// is the address the preview stores.
const normalizedFits = (value: string): boolean => {
  if (value.length > MAX_URL) return false
  try {
    return new URL(value).href.length <= MAX_URL
  } catch {
    return false // httpUrl reports it as well (zod runs every refinement)
  }
}
const querySchema = z.object({ url: httpUrl.refine(normalizedFits, { message: 'invalid_url' }) })

/** GitHub repositories and YouTube/Vimeo videos have their own cards (SPEC §6.4, §6.5, §6.6). */
const hasOwnCard = (url: string): boolean => parseGitHubRepoUrl(url) !== null || parseVideoUrl(url) !== null

/** The page did not give a usable answer (network, timeout, redirects, a non-2xx status, unusable content). Not cached. */
class UpstreamError extends Error {}

/** The preview of `target` (no fragment), reported under `target`. */
async function fetchPreview(target: string): Promise<LinkPreviewResponse> {
  try {
    const response = await safeFetch(target, { requireOk: true, requireHtml: true, stopAfter: '</head>' })
    return await extractPreview(response.body, response.finalUrl, target)
  } catch (error) {
    if (error instanceof BlockedUrlError) throw error
    if (error instanceof SafeFetchError && error.reason === 'not_html') {
      try {
        return minimalPreview(target)
      } catch (cause) {
        throw new UpstreamError('Unusable address', { cause })
      }
    }
    // A SafeFetchError, or a final address or page that gives no valid LinkPreview (over 2048 characters, ...).
    throw new UpstreamError('The page did not answer', { cause: error })
  }
}

/** The preview of a pasted address (normalized, fragment kept), or a thrown `BlockedUrlError` / `UpstreamError`. */
type PreviewLookup = (pasted: URL) => Promise<LinkPreviewResponse>

function createPreviewLookup(deps: RouteDeps): PreviewLookup {
  // Per route set (one per server process in production): previews for a day, and the fetches in flight, so two
  // parallel misses for the same page share one upstream request.
  const load = createCachedLoader<LinkPreviewResponse>(CACHE_ENTRIES, MAX_AGE * 1000, {
    maxBytes: CACHE_BYTES,
    sizeOf: (value) => JSON.stringify(value).length * 2,
  })
  return async (pasted) => {
    if (deps.linkPreview) return { ...(await deps.linkPreview(pasted.href)), url: pasted.href }
    if (usesGitHubFixtures(deps)) return fixtureLinkPreview(pasted.href)
    const key = new URL(pasted)
    key.hash = ''
    const preview = await load(key.href, () => fetchPreview(key.href))
    return { ...preview, url: pasted.href }
  }
}

const lookups = new WeakMap<RouteDeps, PreviewLookup>()

/** The one preview lookup (cache and in-flight fetches) of a route set: `createDataRoutes` passes every module the same deps. */
function previewLookup(deps: RouteDeps): PreviewLookup {
  let lookup = lookups.get(deps)
  if (!lookup) {
    lookup = createPreviewLookup(deps)
    lookups.set(deps, lookup)
  }
  return lookup
}

/** Longest a post waits for its preview (the page fetch itself gives up after 5 s). */
const POST_WAIT_MS = 4000

/**
 * The preview a Link post stores (SPEC §6.6), built by the server and never taken from the client: the same cached lookup
 * as `GET /link-preview` (the composer has usually just asked for it), `undefined` when the address is a repository or a video, when the page does not answer within
 * `POST_WAIT_MS`, or on any failure: the post is then stored with no preview and shows the plain row.
 */
export function linkPreviewFor(deps: RouteDeps): (url: string) => Promise<LinkPreview | undefined> {
  const lookup = previewLookup(deps)
  return async (url) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const pasted = new URL(url)
      if (hasOwnCard(pasted.href)) return undefined
      const waited = new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), POST_WAIT_MS)
      })
      const preview = await Promise.race([lookup(pasted), waited])
      const checked = linkPreviewSchema.safeParse(preview)
      return checked.success ? checked.data : undefined
    } catch {
      return undefined
    } finally {
      clearTimeout(timer)
    }
  }
}

export function linkPreviewRoutes(deps: RouteDeps): Route[] {
  const lookup = previewLookup(deps)
  return [
    {
      method: 'GET',
      path: '/link-preview',
      async handler({ request }) {
        await requireSession(request, deps.auth())
        const { url: raw } = parseQuery(request, querySchema)
        const pasted = new URL(raw)
        if (hasOwnCard(pasted.href)) throw new InvalidInputError('GitHub repositories and videos have their own cards')
        try {
          return json(await lookup(pasted), { maxAge: MAX_AGE })
        } catch (error) {
          if (error instanceof BlockedUrlError) return apiError('blocked_url', 'This address is not allowed', 400)
          if (error instanceof UpstreamError) return apiError('upstream_error', 'The page did not answer', 502)
          throw error
        }
      },
    },
  ]
}
