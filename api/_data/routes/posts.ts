// Post routes (PLAN M2.8, SPEC §6.3, §6.4). Every handler starts with `requireMember`; the acting person is the session's,
// never the input's. Server-only.
import { DataError } from '../../../shared/domain/errors.ts'
import { feedQueryParamsSchema, pageQueryParamsSchema } from '../../../shared/data-api.ts'
import { listingInputSchema, newPostInputSchema, postPatchSchema, repoRefSchema } from '../../../shared/domain/schemas.ts'
import { requireMember } from '../../_auth/session.ts'
import { GitHubError, type GitHubClient } from '../../_lib/github.ts'
import { json, parseBody, parseQuery } from '../../_lib/http.ts'
import { cachedRepoClient } from '../../_lib/repo-cache.ts'
import { githubClientFor, githubErrorResponse, repoInfoLookup } from '../../_proxy/github-repo.ts'
import { linkPreviewFor } from '../../_proxy/link-preview.ts'
import { createListingsServer } from '../repos/listings.ts'
import { createPostsServer } from '../repos/posts.ts'
import type { Route } from '../router.ts'
import { blobStoreOf } from './blobs.ts'
import type { RouteDeps } from './deps.ts'

export function postsRoutes(deps: RouteDeps): Route[] {
  const now = () => deps.now?.() ?? new Date()
  const member = (request: Request) => requireMember(request, deps.db(), deps.auth(), now())
  const blobs = blobStoreOf(deps)
  // The GitHub client of the template check (`is_template`), opened on first use so building the routes reads no secret.
  let client: GitHubClient | undefined
  const github = (() => {
    const cached = cachedRepoClient(() => (client ??= githubClientFor(deps)))
    return () => cached
  })()
  const posts = () => createPostsServer(deps.db(), { ...(deps.now ? { now: deps.now } : {}), ...(deps.hub ? { hub: deps.hub } : {}), blobs, github })
  const listings = () => createListingsServer(deps.db(), { ...(deps.now ? { now: deps.now } : {}), ...(deps.hub ? { hub: deps.hub } : {}), github })
  // The GitHub lookup of `GET /github/repo` (same cache), for the repo refresh.
  const repoInfo = repoInfoLookup(deps)
  // The preview of a link's page (same cache as `GET /link-preview`): the server's own, never the client's (SPEC §6.6).
  const previewOf = linkPreviewFor(deps)

  return [
    {
      method: 'GET',
      path: '/feed',
      async handler({ request }) {
        const me = await member(request)
        const q = parseQuery(request, feedQueryParamsSchema)
        return json(await posts().feed(me, q))
      },
    },
    {
      method: 'GET',
      path: '/users/:id/posts',
      async handler({ request, params }) {
        const me = await member(request)
        const q = parseQuery(request, pageQueryParamsSchema)
        return json(await posts().byAuthor(me, params.id!, q))
      },
    },
    {
      method: 'GET',
      path: '/users/:id/post-counts',
      async handler({ request, params }) {
        await member(request)
        return json(await posts().countsByAuthor(params.id!))
      },
    },
    {
      method: 'GET',
      path: '/models',
      async handler({ request }) {
        await member(request)
        return json(await posts().usedModels())
      },
    },
    {
      method: 'GET',
      path: '/posts/:id',
      async handler({ request, params }) {
        const me = await member(request)
        const post = await posts().get(params.id!, me.userId)
        if (!post) throw new DataError('not_found', 'Post not found')
        return json(post)
      },
    },
    {
      method: 'POST',
      path: '/posts',
      async handler({ request }) {
        const me = await member(request)
        const input = await parseBody(request, newPostInputSchema)
        const preview = input.type === 'link' ? await previewOf(input.url) : undefined
        return json(await posts().create(me, input, preview), { status: 201 })
      },
    },
    {
      method: 'PATCH',
      path: '/posts/:id',
      async handler({ request, params }) {
        const me = await member(request)
        const patch = await parseBody(request, postPatchSchema)
        const preview = patch.url !== undefined ? await previewOf(patch.url) : undefined
        return json(await posts().update(me, params.id!, patch, preview))
      },
    },
    {
      method: 'DELETE',
      path: '/posts/:id',
      async handler({ request, params }) {
        const me = await member(request)
        await posts().remove(me, params.id!)
        return json(null, { status: 204 })
      },
    },
    {
      method: 'PUT',
      path: '/posts/:id/listing',
      async handler({ request, params }) {
        const me = await member(request)
        const input = await parseBody(request, listingInputSchema)
        return json(await listings().put(me, params.id!, input))
      },
    },
    {
      method: 'DELETE',
      path: '/posts/:id/listing',
      async handler({ request, params }) {
        const me = await member(request)
        await listings().unlist(me, params.id!)
        return json(null, { status: 204 })
      },
    },
    {
      method: 'PUT',
      path: '/posts/:id/repo',
      async handler({ request, params }) {
        const me = await member(request)
        const repo = await parseBody(request, repoRefSchema)
        try {
          // The post as stored afterwards: refreshed, or unchanged when its snapshot is under 10 minutes old.
          return json(await posts().refreshRepo(me, params.id!, repo, repoInfo))
        } catch (error) {
          if (error instanceof GitHubError) return githubErrorResponse(error)
          throw error
        }
      },
    },
  ]
}
