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
