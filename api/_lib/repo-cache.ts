// A short cache in front of `getRepo` for the template check (PLAN MK.5 review): the listing writes ask GitHub whether a
// repo is a template, and without this every edit and every PUT would spend a GitHub call. Answers are kept for 60 s per
// repo (success only; an error is never kept), and parallel misses for one repo share one call, like the repo card's
// lookup (`api/_proxy/github-repo.ts`). Server-only; per route set, per process.
import { createLru } from './cache.ts'
import type { GitHubClient, GitHubRepoJson } from './github.ts'

export const REPO_CACHE_TTL_MS = 60_000

export function cachedRepoClient(client: () => Pick<GitHubClient, 'getRepo'>, opts: { ttlMs?: number; max?: number } = {}): Pick<GitHubClient, 'getRepo'> {
  const cache = createLru<GitHubRepoJson>(opts.max ?? 200, opts.ttlMs ?? REPO_CACHE_TTL_MS)
  const inFlight = new Map<string, Promise<GitHubRepoJson>>()
  return {
    getRepo(owner, repo) {
      const key = `${owner}/${repo}`.toLowerCase() // GitHub names are case-insensitive
      const hit = cache.get(key)
      if (hit) return Promise.resolve(hit)
      let pending = inFlight.get(key)
      if (!pending) {
        pending = Promise.resolve()
          .then(() => client().getRepo(owner, repo))
          .then((json) => {
            cache.set(key, json)
            return json
          })
          .finally(() => inFlight.delete(key))
        inFlight.set(key, pending)
      }
      return pending
    },
  }
}
