// GitHub from the recorded fixtures (PLAN M6.5, SPEC §8.7): with `PP_GITHUB_FIXTURES=1` (local e2e only; a deployed
// server refuses it, env.ts) the GitHub routes and the repo refresh read api/_test/fixtures/github/seed/ instead of
// api.github.com, and the Pages check answers from the same files. The embed check and the link preview answer from them
// too (fixtureEmbedCheck, fixtureLinkPreview), so e2e never reaches the network.
// Repos: every seed fixture; `fixture/empty` (no commits: empty tree, no README); `fixture/rate-limited` (429);
// `fixture/missing` and any other repo (404). A file is a short text for any blob of the recorded tree.
import { readdirSync, readFileSync } from 'node:fs'
import type { EmbedCheck, LinkPreviewResponse } from '../../shared/api.ts'
import { samplePreview } from '../../shared/link-fixtures.ts'
import { SEED_REPOS } from '../_db/seed/repos.ts'
import { GitHubError, type GitHubClient, type GitHubRepoJson, type GitHubTreeJson } from './github.ts'
import { defaultPagesUrl } from './live-url.ts'

interface SeedFixture {
  repo: GitHubRepoJson
  tree: GitHubTreeJson
  readme: { path: string; html: string } | null
}

const DIR = new URL('../_test/fixtures/github/seed/', import.meta.url)

const EMPTY: SeedFixture = {
  repo: {
    name: 'empty',
    full_name: 'fixture/empty',
    owner: { login: 'fixture' },
    html_url: 'https://github.com/fixture/empty',
    description: null,
    language: null,
    stargazers_count: 0,
    pushed_at: null,
    created_at: '2026-12-01T10:00:00Z',
    default_branch: 'main',
    homepage: null,
    has_pages: false,
    is_template: false,
  },
  tree: { sha: '', truncated: false, tree: [] },
  readme: null,
}

let loaded: Map<string, SeedFixture> | undefined

/** Every fixture by lower-case `owner/name`, read once. */
function fixtures(): Map<string, SeedFixture> {
  if (!loaded) {
    loaded = new Map([['fixture/empty', EMPTY]])
    for (const file of readdirSync(DIR).filter((name) => name.endsWith('.json'))) {
      const fixture = JSON.parse(readFileSync(new URL(file, DIR), 'utf8')) as SeedFixture
      loaded.set(fixture.repo.full_name.toLowerCase(), fixture)
    }
  }
  return loaded
}

function find(owner: string, repo: string): SeedFixture {
  const key = `${owner}/${repo}`.toLowerCase()
  if (key === 'fixture/rate-limited') throw new GitHubError('rate_limited')
  const fixture = fixtures().get(key)
  if (!fixture) throw new GitHubError('not_found')
  return fixture
}

/** One level of the recorded tree under `dir`, with paths relative to it, as GitHub's `ref:path` tree. */
function level(tree: GitHubTreeJson, dir: string): GitHubTreeJson {
  const prefix = dir ? `${dir}/` : ''
  const entries = tree.tree
    .filter((e) => e.path.startsWith(prefix) && e.path !== dir && !e.path.slice(prefix.length).includes('/'))
    .map((e) => ({ ...e, path: e.path.slice(prefix.length) }))
  return { sha: tree.sha, truncated: false, tree: entries }
}

export function createFixtureGitHubClient(): GitHubClient {
  return {
    async getRepo(owner, repo) {
      return structuredClone(find(owner, repo).repo)
    },
    async getTree(owner, repo, ref, opts = {}) {
      const fixture = find(owner, repo)
      if (fixture === EMPTY) throw new GitHubError('empty_repo')
      const colon = ref.indexOf(':')
      if (colon >= 0) return level(fixture.tree, ref.slice(colon + 1))
      return opts.recursive ? structuredClone(fixture.tree) : level(fixture.tree, '')
    },
    async getRawFile(owner, repo, _ref, path) {
      const fixture = find(owner, repo)
      if (fixture === EMPTY) throw new GitHubError('empty_repo')
      if (!fixture.tree.tree.some((e) => e.path === path && e.type === 'blob')) throw new GitHubError('not_found')
      const bytes = new TextEncoder().encode(`// ${path} (recorded fixture: api/_lib/github-fixtures.ts)\n`)
      return { bytes, size: bytes.byteLength, complete: true }
    },
    async getReadmeHtml(owner, repo) {
      const fixture = find(owner, repo)
      if (fixture === EMPTY) throw new GitHubError('empty_repo')
      return fixture.readme ? { ...fixture.readme } : null
    },
  }
}

/** The Pages check (§6.5.2) from the fixtures: a fixture repo with Pages answers at its default Pages URL. */
export async function confirmFixtureLiveUrl(url: string): Promise<string | null> {
  for (const { repo } of fixtures().values()) {
    if (repo.has_pages && defaultPagesUrl(repo.owner.login, repo.name) === url) return url
  }
  return null
}

/**
 * The embed check (§6.5.5) from the fixtures: a seed repo's live site answers the verdict its seed notes recorded
 * (`frame-blocked` -> X-Frame-Options, else embeddable), as src/mocks/fixtures/github/ has it; any other site is
 * unreachable. Nothing is fetched.
 */
export function fixtureEmbedCheck(target: string): EmbedCheck {
  for (const seed of SEED_REPOS) {
    if (!seed.ref.liveUrl) continue
    const finalUrl = new URL(seed.ref.liveUrl).href
    if (finalUrl !== target) continue
    return seed.expect === 'frame-blocked' ? { embeddable: false, reason: 'x-frame-options', finalUrl } : { embeddable: true, finalUrl }
  }
  return { embeddable: false, reason: 'unreachable' }
}

/** The link preview (§6.6) from the sample sites (shared/link-fixtures.ts), else from the host name alone: nothing is fetched. */
export function fixtureLinkPreview(url: string, now: Date = new Date()): LinkPreviewResponse {
  return samplePreview(url, now)
}
