// GitHub API fixtures for the M6 tests (PLAN M6.3): recorded-shape responses in ./fixtures/github/ (the fields the client
// reads plus a few it ignores), and msw handlers that serve them. Nothing here reaches the network.
import { readFileSync } from 'node:fs'
import { HttpResponse } from 'msw'
import { http } from 'msw/http'

export const GITHUB_API = 'https://api.github.com'

export type RepoFixture = 'repo-pages' | 'repo-homepage' | 'repo-plain' | 'repo-user-site'

/** A fresh copy of a fixture, so a test may change it. */
export function githubFixture(name: RepoFixture | 'tree'): Record<string, unknown> {
  return JSON.parse(readFileSync(new URL(`./fixtures/github/${name}.json`, import.meta.url), 'utf8')) as Record<string, unknown>
}

/** Serves `GET /repos/:owner/:repo` with `body` (a fixture by default, its `full_name` decides the path). */
export function repoHandler(fixture: RepoFixture | Record<string, unknown>, onRequest?: (request: Request) => void) {
  const body = typeof fixture === 'string' ? githubFixture(fixture) : fixture
  return http.get(`${GITHUB_API}/repos/${String(body.full_name)}`, ({ request }) => {
    onRequest?.(request)
    return HttpResponse.json(body)
  })
}

/**
 * The seed repos of api/_db/seed/repos.ts as GitHub answered for them (SPEC §8.4): `repo` (with the seed's 2026-12-07
 * snapshot values), an abbreviated `tree` (the first entries of the real top level, plus `abort-api/` of mdn/dom-examples
 * from the real recursive tree; vercel/next.js is marked `truncated` like a big repo's recursive tree) and an
 * abbreviated `readme` (GitHub's rendered HTML, with its real relative links). Recorded 2026-12-11.
 */
export interface SeedRepoFixture {
  repo: Record<string, unknown> & { full_name: string }
  tree: { sha: string; truncated: boolean; tree: { path: string; type: string; size?: number }[] }
  readme: { path: string; html: string } | null
}

export function seedRepoFixture(fullName: string): SeedRepoFixture {
  const file = new URL(`./fixtures/github/seed/${fullName.replace('/', '_')}.json`, import.meta.url)
  return JSON.parse(readFileSync(file, 'utf8')) as SeedRepoFixture
}

/** One level of `entries` under `dir` ('' is the top level), with paths relative to it, as GitHub's non-recursive tree. */
function level(entries: SeedRepoFixture['tree']['tree'], dir: string) {
  const prefix = dir ? `${dir}/` : ''
  return entries
    .filter((e) => e.path.startsWith(prefix) && !e.path.slice(prefix.length).includes('/') && e.path !== dir)
    .map((e) => ({ ...e, path: e.path.slice(prefix.length) }))
}

/** msw handlers serving every seed repo's metadata, tree (`ref`, `ref?recursive=1` and `ref:path`) and README. */
export function seedRepoHandlers(fullNames: readonly string[]) {
  return fullNames.flatMap((fullName) => {
    const fixture = seedRepoFixture(fullName)
    const base = `${GITHUB_API}/repos/${fullName}`
    return [
      http.get(base, () => HttpResponse.json(fixture.repo)),
      http.get(`${base}/git/trees/*`, ({ request }) => {
        const url = new URL(request.url)
        const spec = decodeURIComponent(url.pathname.slice(url.pathname.indexOf('/git/trees/') + '/git/trees/'.length))
        const colon = spec.indexOf(':')
        const { sha, tree } = fixture.tree
        if (colon >= 0) return HttpResponse.json({ sha, truncated: false, tree: level(tree, spec.slice(colon + 1)) })
        if (url.searchParams.get('recursive') === '1') return HttpResponse.json(fixture.tree)
        return HttpResponse.json({ sha, truncated: false, tree: level(tree, '') })
      }),
      http.get(`${base}/readme`, () =>
        fixture.readme
          ? new HttpResponse(fixture.readme.html, { headers: { 'Content-Type': 'application/vnd.github.html+json; charset=utf-8' } })
          : HttpResponse.json({ message: 'Not Found' }, { status: 404 }),
      ),
    ]
  })
}
