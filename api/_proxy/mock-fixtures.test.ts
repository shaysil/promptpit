// The browser mocks' GitHub fixtures (PLAN M6.5, SPEC §8.7) are what the real routes answer for the recorded seed-repo
// fixtures of api/_test/fixtures/github/seed/, so dev and e2e mocks cannot drift from the server. To rewrite them after a
// route or fixture change: `UPDATE_MOCK_FIXTURES=1 npx vitest run --project server api/_proxy/mock-fixtures.test.ts`.
import { readFileSync, writeFileSync } from 'node:fs'
import { HttpResponse } from 'msw'
import { http } from 'msw/http'
import { describe, expect, it, vi } from 'vitest'
import { EmbedCheckSchema, ReadmeSchema, RepoInfoSchema, RepoTreeSchema, type EmbedCheck, type RepoInfo } from '../../shared/api.ts'
import type { Auth } from '../_auth/auth.ts'
import { SEED_REPOS, type SeedRepo } from '../_db/seed/repos.ts'
import { createRouter } from '../_data/router.ts'
import type { RouteDeps } from '../_data/routes/deps.ts'
import { createDataRoutes } from '../_data/routes/index.ts'
import { seedRepoHandlers } from '../_test/github.ts'
import { server as msw } from '../_test/setup.ts'
import { EMPTY_TREE_SHA } from './github-code.ts'

const FIXTURES = new URL('../../src/mocks/fixtures/github/', import.meta.url)
const SEEDS = SEED_REPOS.map((r) => `${r.owner}/${r.name}`)
const UPDATE = process.env.UPDATE_MOCK_FIXTURES === '1'

function router(opts: { fixtures?: boolean } = {}) {
  const getSession = vi.fn(async () => ({ user: { id: 'u1', email: 'a@x.io', role: 'user', banned: false, emailVerified: true } }))
  const deps: RouteDeps = {
    db: () => {
      throw new Error('db opened')
    },
    auth: () => ({ api: { getSession } }) as unknown as Auth,
    githubToken: () => undefined,
    ...(opts.fixtures ? { githubFixtures: () => true } : {}),
  }
  const route = createRouter(createDataRoutes(deps))
  return async (path: string, query: Record<string, string>) => {
    const response = await route(new Request(`https://app.test/api/data/${path}?${new URLSearchParams(query).toString()}`))
    expect(response.status, path).toBe(200)
    return ((await response.json()) as { data: unknown }).data
  }
}

/** The embed check the seed notes recorded for the repo's live site (SPEC §8.4), or null without one. */
function embedFor(seed: SeedRepo, info: RepoInfo): EmbedCheck | null {
  if (!info.live) return null
  const finalUrl = new URL(info.live.url).href
  return seed.expect === 'frame-blocked' ? { embeddable: false, reason: 'x-frame-options', finalUrl } : { embeddable: true, finalUrl }
}

function compareOrWrite(file: string, expected: unknown) {
  const url = new URL(file, FIXTURES)
  if (UPDATE) writeFileSync(url, `${JSON.stringify(expected, null, 2)}\n`)
  expect(JSON.parse(readFileSync(url, 'utf8'))).toEqual(expected)
}

describe('src/mocks/fixtures/github', () => {
  it.each(SEED_REPOS.map((seed) => [`${seed.owner}/${seed.name}`, seed] as const))(
    '%s is what the routes answer for the recorded GitHub responses',
    async (_name, seed) => {
      msw.use(
        ...seedRepoHandlers(SEEDS),
        // The Pages sites answer (SPEC §6.5.2 confirms them with a GET).
        http.get('https://mdn.github.io/*', () => new HttpResponse('<html></html>', { headers: { 'Content-Type': 'text/html' } })),
      )
      const get = router()
      const query = { owner: seed.owner, repo: seed.name }
      const repo = RepoInfoSchema.parse(await get('github/repo', query))
      const tree = RepoTreeSchema.parse(await get('github/tree', { ...query, ref: repo.defaultBranch }))
      const readme = ReadmeSchema.parse(await get('github/readme', query))
      // Every seed finds the live site the seed recorded (vitejs/vite's `http://vite.dev` homepage is upgraded to https).
      expect(repo.live?.url ?? null).toBe(seed.ref.liveUrl ?? null)
      const embed = embedFor(seed, repo)
      if (embed) EmbedCheckSchema.parse(embed)
      compareOrWrite(`${seed.owner}_${seed.name}.json`, { repo, tree, readme, embed })
    },
  )

  it.each(SEED_REPOS.map((seed) => [`${seed.owner}/${seed.name}`, seed] as const))(
    '%s: with PP_GITHUB_FIXTURES the routes give the same answers with no network at all',
    async (_name, seed) => {
      const urls: string[] = []
      const listener = ({ request }: { request: Request }) => urls.push(request.url)
      msw.events.on('request:start', listener)
      try {
        const get = router({ fixtures: true })
        const query = { owner: seed.owner, repo: seed.name }
        const repo = RepoInfoSchema.parse(await get('github/repo', query))
        const tree = RepoTreeSchema.parse(await get('github/tree', { ...query, ref: repo.defaultBranch }))
        const readme = ReadmeSchema.parse(await get('github/readme', query))
        const recorded = JSON.parse(readFileSync(new URL(`${seed.owner}_${seed.name}.json`, FIXTURES), 'utf8')) as Record<string, unknown>
        expect({ repo, tree, readme }).toEqual({ repo: recorded.repo, tree: recorded.tree, readme: recorded.readme })
        // The embed check of its live site gives the recorded verdict too (fixtureEmbedCheck, no fetch).
        if (repo.live) expect(await get('embed-check', { url: repo.live.url })).toEqual(recorded.embed)
      } finally {
        msw.events.removeListener('request:start', listener)
      }
      expect(urls).toEqual([])
    },
  )

  it('fixture/empty is an empty repository: no README, the empty tree, no live site', () => {
    const fixture = JSON.parse(readFileSync(new URL('fixture_empty.json', FIXTURES), 'utf8')) as Record<string, unknown>
    expect(RepoInfoSchema.parse(fixture.repo)).toMatchObject({ owner: 'fixture', name: 'empty', live: null })
    expect(RepoTreeSchema.parse(fixture.tree)).toMatchObject({ sha: EMPTY_TREE_SHA, entries: [] })
    expect(ReadmeSchema.parse(fixture.readme)).toEqual({ html: null })
    expect(fixture.embed).toBeNull()
  })
})
