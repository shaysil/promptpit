// GET /api/data/embed-check?url (SPEC §6.5.5, §8.5): may the live-app viewer frame this site? Mounted in the data
// router (PLAN M6, 2026-12-11), session required. The site is fetched with safeFetch (redirects followed and
// re-validated) and judged by its enforced headers against our own origin. Server-only. With `PP_GITHUB_FIXTURES=1`
// (local e2e, M6.5) nothing is fetched: a seed repo's live site answers its recorded verdict, any other is unreachable.
import { z } from 'zod'
import type { EmbedCheck } from '../../shared/api.ts'
import { httpUrl } from '../../shared/domain/schemas.ts'
import { requireSession } from '../_auth/session.ts'
import { createLru } from '../_lib/cache.ts'
import { fixtureEmbedCheck } from '../_lib/github-fixtures.ts'
import { checkFramePolicy } from '../_lib/frame-policy.ts'
import { apiError, json, parseQuery } from '../_lib/http.ts'
import { BlockedUrlError, safeFetch } from '../_lib/safe-fetch.ts'
import type { Route } from '../_data/router.ts'
import type { RouteDeps } from '../_data/routes/deps.ts'
import { usesGitHubFixtures } from './github-repo.ts'

const MAX_AGE = 3600
const querySchema = z.object({ url: httpUrl.refine((value) => value.length <= 2048, { message: 'invalid_url' }) })

/** A fetch failure that is not ours to cache. */
const UNREACHABLE: EmbedCheck = { embeddable: false, reason: 'unreachable' }

async function check(target: string, embedderOrigin: string): Promise<EmbedCheck> {
  try {
    // Only the response head matters, so no body is read.
    const response = await safeFetch(target, { maxBytes: 0 })
    const policy = checkFramePolicy(response.headers, embedderOrigin, new URL(response.finalUrl).origin)
    return { ...policy, finalUrl: response.finalUrl }
  } catch (error) {
    if (error instanceof BlockedUrlError) throw error
    return UNREACHABLE
  }
}

export function embedCheckRoutes(deps: RouteDeps): Route[] {
  // Per route set (one per server process in production): answers for an hour, and the checks in flight, so two
  // parallel misses for the same site share one upstream request.
  const cache = createLru<EmbedCheck>(500, MAX_AGE * 1000)
  const inFlight = new Map<string, Promise<EmbedCheck>>()

  const lookup = (target: string, embedderOrigin: string): Promise<EmbedCheck> => {
    const key = `${embedderOrigin} ${target}`
    const cached = cache.get(key)
    if (cached) return Promise.resolve(cached)
    let pending = inFlight.get(key)
    if (!pending) {
      pending = check(target, embedderOrigin)
        .then((result) => {
          if (result.reason !== 'unreachable') cache.set(key, result)
          return result
        })
        .finally(() => inFlight.delete(key))
      inFlight.set(key, pending)
    }
    return pending
  }

  return [
    {
      method: 'GET',
      path: '/embed-check',
      async handler({ request, url }) {
        await requireSession(request, deps.auth())
        const { url: raw } = parseQuery(request, querySchema)
        const target = new URL(raw).href
        try {
          const result = usesGitHubFixtures(deps) ? fixtureEmbedCheck(target) : await lookup(target, url.origin)
          return result.reason === 'unreachable' ? json(result, { noStore: true }) : json(result, { maxAge: MAX_AGE })
        } catch (error) {
          if (error instanceof BlockedUrlError) return apiError('blocked_url', 'This address is not allowed', 400)
          throw error
        }
      },
    },
  ]
}
