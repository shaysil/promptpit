// msw handlers of the proxy routes for the web (jsdom) tests (PLAN M6.5): GitHub, the embed check and the link preview
// answer from fixtures. Only those routes are here: every other data and auth request has no handler. (e2e needs no
// browser mocks: its server answers GitHub from the same recorded fixtures, `PP_GITHUB_FIXTURES`, api/_lib/github-fixtures.ts.)
// Fixtures: one per seed repo (written from the real routes by api/_proxy/mock-fixtures.test.ts), `fixture/empty`
// (no README, empty tree); `fixture/rate-limited` answers 429 and `fixture/missing` (and any unknown repo) 404.
import { HttpResponse } from 'msw'
import { http } from 'msw/http'
import type { EmbedCheck, Readme, RepoFile, RepoInfo, RepoTree } from '@shared/api.ts'
import { DATA_ROUTES } from '@shared/data-api.ts'
import type { LinkPreview } from '@shared/domain/types.ts'

export interface RepoFixture {
  repo: RepoInfo
  tree: RepoTree
  readme: Readme
  embed: EmbedCheck | null
}

const files = import.meta.glob<RepoFixture>('./fixtures/github/*.json', { eager: true, import: 'default' })

/** Every repo fixture by lower-case `owner/name`. */
export const REPO_FIXTURES: ReadonlyMap<string, RepoFixture> = new Map(
  Object.values(files).map((fixture) => [fixture.repo.fullName.toLowerCase(), fixture]),
)

/** A route's path pattern, taken from the data layer's own path builders (any origin, any query). */
const pathOf = (built: string) => `*${new URL(built, 'http://localhost').pathname}`

const ROUTE = {
  repo: pathOf(DATA_ROUTES.githubRepo('o', 'r')),
  tree: pathOf(DATA_ROUTES.githubTree('o', 'r', 'ref')),
  file: pathOf(DATA_ROUTES.githubFile('o', 'r', 'ref', 'p')),
  readme: pathOf(DATA_ROUTES.githubReadme('o', 'r')),
  embedCheck: pathOf(DATA_ROUTES.embedCheck('https://x.test/')),
  linkPreview: pathOf(DATA_ROUTES.linkPreview('https://x.test/')),
}

const NO_STORE = { 'Cache-Control': 'no-store' }
const data = (value: unknown) => HttpResponse.json({ data: value }, { headers: { 'Cache-Control': 'private, max-age=600' } })
const failure = (status: number, code: string, message: string) =>
  HttpResponse.json({ error: { code, message } }, { status, headers: NO_STORE })

/** The fixture a request's `owner` and `repo` name, or the error response that stands for it. */
function repoOf(request: Request): RepoFixture | Response {
  const query = new URL(request.url).searchParams
  const fullName = `${query.get('owner') ?? ''}/${query.get('repo') ?? ''}`.toLowerCase()
  if (fullName === 'fixture/rate-limited') return failure(429, 'rate_limited', 'GitHub previews are temporarily unavailable')
  return REPO_FIXTURES.get(fullName) ?? failure(404, 'not_found', 'Repository not found')
}

/** One level of a recursive tree: the entries right under `dir`, with full paths, as the route answers for `path`. */
function level(tree: RepoTree, dir: string): RepoTree {
  const prefix = `${dir}/`
  const entries = tree.entries.filter((e) => e.path.startsWith(prefix) && !e.path.slice(prefix.length).includes('/'))
  return { ...tree, truncated: false, entries }
}

const IMAGE = /\.(png|jpe?g|gif|webp|svg)$/i

function fileOf(fixture: RepoFixture, ref: string, path: string): RepoFile | null {
  const entry = fixture.tree.entries.find((e) => e.path === path && e.type === 'blob')
  if (!entry) return null
  const { owner, name } = fixture.repo
  const rawUrl = `https://raw.githubusercontent.com/${owner}/${name}/${encodeURIComponent(ref)}/${path.split('/').map(encodeURIComponent).join('/')}`
  const size = entry.size ?? 0
  if (IMAGE.test(path)) return { path, size, kind: 'image', rawUrl }
  if (size > 1_000_000) return { path, size, kind: 'too_large', rawUrl }
  return { path, size, kind: 'text', content: `// ${path}: mock content (src/mocks/handlers.ts)\n`, rawUrl }
}

export const handlers = [
  http.get(ROUTE.repo, ({ request }) => {
    const fixture = repoOf(request)
    return fixture instanceof Response ? fixture : data(fixture.repo)
  }),
  http.get(ROUTE.tree, ({ request }) => {
    const fixture = repoOf(request)
    if (fixture instanceof Response) return fixture
    const path = new URL(request.url).searchParams.get('path')
    return data(path ? level(fixture.tree, path) : fixture.tree)
  }),
  http.get(ROUTE.file, ({ request }) => {
    const fixture = repoOf(request)
    if (fixture instanceof Response) return fixture
    const query = new URL(request.url).searchParams
    const file = fileOf(fixture, query.get('ref') ?? '', query.get('path') ?? '')
    return file ? data(file) : failure(404, 'not_found', 'File not found')
  }),
  http.get(ROUTE.readme, ({ request }) => {
    const fixture = repoOf(request)
    return fixture instanceof Response ? fixture : data(fixture.readme)
  }),
  // The recorded answer for a fixture's live site; any other site counts as unreachable (nothing is fetched).
  http.get(ROUTE.embedCheck, ({ request }) => {
    const raw = new URL(request.url).searchParams.get('url') ?? ''
    let target: string
    try {
      target = new URL(raw).href
    } catch {
      return failure(400, 'invalid_input', 'Invalid url')
    }
    for (const fixture of REPO_FIXTURES.values()) {
      if (fixture.embed && fixture.embed.finalUrl === target) return data(fixture.embed)
    }
    return HttpResponse.json({ data: { embeddable: false, reason: 'unreachable' } satisfies EmbedCheck }, { headers: NO_STORE })
  }),
  // A preview made from the address alone, so a link card has a title without fetching the page.
  http.get(ROUTE.linkPreview, ({ request }) => {
    const raw = new URL(request.url).searchParams.get('url') ?? ''
    let url: URL
    try {
      url = new URL(raw)
    } catch {
      return failure(400, 'invalid_input', 'Invalid url')
    }
    const preview: LinkPreview = { url: raw, title: url.hostname, siteName: url.hostname, fetchedAt: new Date().toISOString() }
    return data(preview)
  }),
]
