// The browser mocks (PLAN M6.5, SPEC §8.7) answer only the proxy routes. Here they run in msw/node with a catch-all
// behind them that stands for the real local server: a request the mocks do not match reaches it.
import { HttpResponse } from 'msw'
import { http } from 'msw/http'
import { setupServer } from 'msw/node'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { EmbedCheckSchema, ReadmeSchema, RepoFileSchema, RepoInfoSchema, RepoTreeSchema } from '@shared/api.ts'
import { DATA_ROUTES } from '@shared/data-api.ts'
import { linkPreviewSchema } from '@shared/domain/schemas.ts'
import { ApiClientError, getJson } from '@/data/api-client'
import { handlers, REPO_FIXTURES } from './handlers'

const reachedServer: string[] = []
const server = setupServer(
  ...handlers,
  http.all('*', ({ request }) => {
    const url = new URL(request.url)
    reachedServer.push(`${request.method} ${url.pathname}`)
    return HttpResponse.json({ data: 'from the server' })
  }),
)

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterAll(() => server.close())

const errorOf = (promise: Promise<unknown>) =>
  promise.then(
    () => undefined,
    (error: unknown) => (error instanceof ApiClientError ? error.code : String(error)),
  )

describe('the browser mocks', () => {
  it('with the mocks running, GET /api/data/feed and the auth and post routes still reach the server', async () => {
    const send = (method: string, path: string) => fetch(new URL(path, window.location.origin), { method })
    await send('GET', DATA_ROUTES.feed())
    await send('GET', '/api/auth/get-session')
    await send('PUT', DATA_ROUTES.postRepo('p1'))
    await send('POST', DATA_ROUTES.posts())
    expect(reachedServer).toEqual(['GET /api/data/feed', 'GET /api/auth/get-session', 'PUT /api/data/posts/p1/repo', 'POST /api/data/posts'])
  })

  it('has one fixture per seed repo, plus fixture/empty, each valid for its route', () => {
    expect([...REPO_FIXTURES.keys()].sort()).toEqual([
      'fixture/empty',
      'mdn/dom-examples',
      'mdn/webaudio-examples',
      'octocat/hello-world',
      'vercel/next.js',
      'vitejs/vite',
    ])
    for (const fixture of REPO_FIXTURES.values()) {
      RepoInfoSchema.parse(fixture.repo)
      RepoTreeSchema.parse(fixture.tree)
      ReadmeSchema.parse(fixture.readme)
      if (fixture.embed) EmbedCheckSchema.parse(fixture.embed)
    }
  })

  it('answers a repo with its live site: pages, none, homepage', async () => {
    const live = async (owner: string, repo: string) => (await getJson(DATA_ROUTES.githubRepo(owner, repo), RepoInfoSchema)).live
    expect(await live('mdn', 'dom-examples')).toEqual({ url: 'https://mdn.github.io/dom-examples/', source: 'pages' })
    expect(await live('octocat', 'Hello-World')).toBeNull()
    expect(await live('vercel', 'next.js')).toEqual({ url: 'https://nextjs.org', source: 'homepage' })
  })

  it('fixture/rate-limited is 429 rate_limited; fixture/missing and an unknown repo are 404', async () => {
    expect(await errorOf(getJson(DATA_ROUTES.githubRepo('fixture', 'rate-limited'), RepoInfoSchema))).toBe('rate_limited')
    expect(await errorOf(getJson(DATA_ROUTES.githubTree('fixture', 'rate-limited', 'main'), RepoTreeSchema))).toBe('rate_limited')
    expect(await errorOf(getJson(DATA_ROUTES.githubRepo('fixture', 'missing'), RepoInfoSchema))).toBe('not_found')
    expect(await errorOf(getJson(DATA_ROUTES.githubRepo('someone', 'unknown'), RepoInfoSchema))).toBe('not_found')
  })

  it('fixture/empty has no README and an empty tree', async () => {
    expect(await getJson(DATA_ROUTES.githubReadme('fixture', 'empty'), ReadmeSchema)).toEqual({ html: null })
    expect((await getJson(DATA_ROUTES.githubTree('fixture', 'empty', 'main'), RepoTreeSchema)).entries).toEqual([])
  })

  it('serves a tree level, a text file, and 404 for a file not in the tree', async () => {
    const top = await getJson(DATA_ROUTES.githubTree('mdn', 'dom-examples', 'main'), RepoTreeSchema)
    const dir = top.entries.find((e) => e.type === 'tree' && top.entries.some((f) => f.path.startsWith(`${e.path}/`)))!
    const level = await getJson(DATA_ROUTES.githubTree('mdn', 'dom-examples', 'main', dir.path), RepoTreeSchema)
    expect(level.entries.length).toBeGreaterThan(0)
    expect(level.entries.every((e) => e.path.startsWith(`${dir.path}/`) && !e.path.slice(dir.path.length + 1).includes('/'))).toBe(true)
    const blob = top.entries.find((e) => e.type === 'blob')!
    const file = await getJson(DATA_ROUTES.githubFile('mdn', 'dom-examples', 'main', blob.path), RepoFileSchema)
    expect(file).toMatchObject({ path: blob.path, kind: 'text' })
    expect(await errorOf(getJson(DATA_ROUTES.githubFile('mdn', 'dom-examples', 'main', 'nope.ts'), RepoFileSchema))).toBe('not_found')
  })

  it('answers the embed check from the fixtures, and unreachable for any other site', async () => {
    const check = (url: string) => getJson(DATA_ROUTES.embedCheck(url), EmbedCheckSchema)
    expect(await check('https://nextjs.org')).toEqual({ embeddable: false, reason: 'x-frame-options', finalUrl: 'https://nextjs.org/' })
    expect(await check('https://mdn.github.io/dom-examples/')).toEqual({ embeddable: true, finalUrl: 'https://mdn.github.io/dom-examples/' })
    expect(await check('https://elsewhere.example/')).toEqual({ embeddable: false, reason: 'unreachable' })
  })

  it('answers a link preview from the address alone', async () => {
    const preview = await getJson(DATA_ROUTES.linkPreview('https://example.com/a'), linkPreviewSchema)
    expect(preview).toMatchObject({ url: 'https://example.com/a', title: 'example.com' })
  })

  it('answers the sample sites with a full card', async () => {
    const preview = await getJson(DATA_ROUTES.linkPreview('https://articles.example.com/x'), linkPreviewSchema)
    expect(preview).toMatchObject({ url: 'https://articles.example.com/x', title: 'Ten prompt patterns that work', siteName: 'Example Articles' })
  })
})
