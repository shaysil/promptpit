// GET /api/data/github/repo?owner&repo (SPEC §6.5.2, §8.5): a repo's metadata plus its resolved live site. Mounted in
// the data router (PLAN M6, 2026-12-11), session required. GitHub answers are held for 600 s in an in-memory LRU, and a
// lookup in flight is shared, so parallel misses make one GitHub call. `PUT /posts/:id/repo` uses the same lookup.
// Server-only: `GITHUB_TOKEN` comes from `serverEnv()` (or the injected `githubToken`) and only reaches the client.
import { z } from 'zod'
import { RepoInfoSchema, type RepoInfo } from '../../shared/api.ts'
import { httpUrl } from '../../shared/domain/schemas.ts'
import { requireSession } from '../_auth/session.ts'
import { createLru } from '../_lib/cache.ts'
import { serverEnv } from '../_lib/env.ts'
import { createGitHubClient, GitHubError, type GitHubClient, type GitHubRepoJson } from '../_lib/github.ts'
import { confirmFixtureLiveUrl, createFixtureGitHubClient } from '../_lib/github-fixtures.ts'
import { apiError, json, parseQuery } from '../_lib/http.ts'
import { confirmLiveUrl, resolveLiveUrl } from '../_lib/live-url.ts'
import type { Route } from '../_data/router.ts'
import type { RouteDeps } from '../_data/routes/deps.ts'

const MAX_AGE = 600

/** GitHub logins and repo names, path-safe (never `.` or `..`). */
export const githubRepoQuerySchema = z.object({
  owner: z.string().regex(/^[A-Za-z0-9-]{1,39}$/),
  repo: z.string().regex(/^(?!\.\.?$)[A-Za-z0-9._-]{1,100}$/),
})

/** The `RepoInfo` of a GitHub repo, with the live site found by `resolveLiveUrl`. A body that does not fit is `upstream_error`. */
async function toRepoInfo(json: GitHubRepoJson, confirm: (url: string) => Promise<string | null>): Promise<RepoInfo> {
  // GitHub sends "" for a cleared homepage, and the field is free text: only an http(s) address is kept.
  const homepage = json.homepage ? (httpUrl.safeParse(json.homepage).data ?? null) : null
  const owner = json.owner.login
  const live = await resolveLiveUrl({ owner, name: json.name, hasPages: json.has_pages, homepage }, confirm)
  const parsed = RepoInfoSchema.safeParse({
    owner,
    name: json.name,
    fullName: json.full_name,
    url: json.html_url,
    description: json.description,
    language: json.language,
    stars: json.stargazers_count,
    pushedAt: json.pushed_at ?? json.created_at,
    defaultBranch: json.default_branch,
    homepage,
    hasPages: json.has_pages,
    live,
    ...(json.is_template ? { isTemplate: true } : {}),
  })
  if (!parsed.success) throw new GitHubError('upstream_error')
  return parsed.data
}

/** Whether this route set answers GitHub from the recorded fixtures (local e2e, `PP_GITHUB_FIXTURES=1`). */
export function usesGitHubFixtures(deps: RouteDeps): boolean {
  if (deps.githubFixtures) return deps.githubFixtures()
  // Tests that inject a token (or none) configure GitHub themselves and never read the environment.
  if (deps.githubToken) return false
  return (deps.env ? deps.env() : serverEnv()).githubFixtures
}

/** The GitHub client of a route set: the fixtures, or api.github.com with `GITHUB_TOKEN`. */
export function githubClientFor(deps: RouteDeps): GitHubClient {
  if (usesGitHubFixtures(deps)) return createFixtureGitHubClient()
  return createGitHubClient({ token: deps.githubToken ? deps.githubToken() : serverEnv().githubToken })
}

export type RepoInfoLookup = (owner: string, name: string) => Promise<RepoInfo>

function createRepoInfoLookup(deps: RouteDeps): RepoInfoLookup {
  const cache = createLru<RepoInfo>(500, MAX_AGE * 1000)
  const inFlight = new Map<string, Promise<RepoInfo>>()
  let client: GitHubClient | undefined
  // Opened on the first lookup, so building the routes reads no secret.
  const github = () => (client ??= githubClientFor(deps))
  const confirm = (url: string) => (usesGitHubFixtures(deps) ? confirmFixtureLiveUrl(url) : confirmLiveUrl(url))

  return (owner, name) => {
    // GitHub owner and repo names are case-insensitive.
    const key = `${owner}/${name}`.toLowerCase()
    const cached = cache.get(key)
    if (cached) return Promise.resolve(cached)
    let pending = inFlight.get(key)
    if (!pending) {
      pending = github()
        .getRepo(owner, name)
        .then((repo) => toRepoInfo(repo, confirm))
        .then((info) => {
          cache.set(key, info)
          return info
        })
        .finally(() => inFlight.delete(key))
      inFlight.set(key, pending)
    }
    return pending
  }
}

const lookups = new WeakMap<RouteDeps, RepoInfoLookup>()

/** The one repo-info lookup (cache and in-flight calls) of a route set: `createDataRoutes` passes every module the same deps. */
export function repoInfoLookup(deps: RouteDeps): RepoInfoLookup {
  let lookup = lookups.get(deps)
  if (!lookup) {
    lookup = createRepoInfoLookup(deps)
    lookups.set(deps, lookup)
  }
  return lookup
}

/** The API error for a failed GitHub call. Never cached (`apiError` is `no-store`). */
export function githubErrorResponse(error: GitHubError): Response {
  switch (error.code) {
    case 'rate_limited':
      return apiError('rate_limited', 'GitHub previews are temporarily unavailable', 429)
    case 'not_found':
      return apiError('not_found', 'Repository not found', 404)
    default:
      return apiError('upstream_error', 'GitHub did not answer', 502)
  }
}

export function githubRepoRoutes(deps: RouteDeps): Route[] {
  const lookup = repoInfoLookup(deps)
  return [
    {
      method: 'GET',
      path: '/github/repo',
      async handler({ request }) {
        await requireSession(request, deps.auth())
        const { owner, repo } = parseQuery(request, githubRepoQuerySchema)
        try {
          return json(await lookup(owner, repo), { maxAge: MAX_AGE })
        } catch (error) {
          if (error instanceof GitHubError) return githubErrorResponse(error)
          throw error
        }
      },
    },
  ]
}
