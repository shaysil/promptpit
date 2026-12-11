// GET /api/data/github/{tree,file,readme} (PLAN M6.4, SPEC §6.5.4, §8.5; Review focus 4), mounted in the data router.
// The session is a stub auth (no database); GitHub is msw (the seed-repo fixtures and per-test handlers), so nothing
// reaches the network.
import { delay, HttpResponse } from 'msw'
import { http } from 'msw/http'
import { describe, expect, it, vi } from 'vitest'
import { ReadmeSchema, RepoFileSchema, RepoTreeSchema, type RepoTree } from '../../shared/api.ts'
import type { Auth } from '../_auth/auth.ts'
import { SEED_REPOS } from '../_db/seed/repos.ts'
import { createRouter } from '../_data/router.ts'
import type { RouteDeps } from '../_data/routes/deps.ts'
import { createDataRoutes } from '../_data/routes/index.ts'
import { GITHUB_API, seedRepoFixture, seedRepoHandlers } from '../_test/github.ts'
import { server as msw } from '../_test/setup.ts'

const APP = 'https://app.test'
const SEEDS = SEED_REPOS.map((r) => `${r.owner}/${r.name}`)

function setup(opts: { signedIn?: boolean } = {}) {
  const getSession = vi.fn(async () =>
    opts.signedIn === false ? null : { user: { id: 'u1', email: 'a@x.io', role: 'user', banned: false, emailVerified: true } },
  )
  const deps: RouteDeps = {
    db: () => {
      throw new Error('db opened')
    },
    auth: () => ({ api: { getSession } }) as unknown as Auth,
    githubToken: () => undefined,
  }
  const router = createRouter(createDataRoutes(deps))
  const get = (route: string, query: Record<string, string>) =>
    router(new Request(`${APP}/api/data/github/${route}?${new URLSearchParams(query).toString()}`))
  return { router, get }
}

const errorOf = async (response: Response) => ((await response.json()) as { error: { code: string } }).error
const dataOf = async (response: Response) => ((await response.json()) as { data: unknown }).data

function countRequests() {
  const urls: string[] = []
  const listener = ({ request }: { request: Request }) => urls.push(request.url)
  msw.events.on('request:start', listener)
  return { urls, stop: () => msw.events.removeListener('request:start', listener) }
}

const rawFile = (path: string, body: string | Uint8Array<ArrayBuffer>) =>
  http.get(`${GITHUB_API}/repos/maya/prompt-gallery/contents/${path}`, () => new HttpResponse(body))

describe('the code viewer routes', () => {
  it.each([
    ['tree', { owner: 'mdn', repo: 'dom-examples', ref: 'main' }],
    ['file', { owner: 'mdn', repo: 'dom-examples', ref: 'main', path: 'README.md' }],
    ['readme', { owner: 'mdn', repo: 'dom-examples' }],
  ])('%s answers 401 without a session, and GitHub is not called', async (route, query) => {
    const log = countRequests()
    const response = await setup({ signedIn: false }).get(route, query)
    log.stop()
    expect(response.status).toBe(401)
    expect((await errorOf(response)).code).toBe('unauthenticated')
    expect(log.urls).toEqual([])
  })

  it.each([
    ['tree', { owner: 'o', repo: 'r', ref: '../x' }],
    ['tree', { owner: 'o', repo: 'r' }],
    ['tree', { owner: 'o', repo: 'r', ref: 'main:src' }],
    ['tree', { owner: 'o', repo: 'r', ref: 'main', path: '../etc' }],
    ['tree', { owner: 'o', repo: 'r', ref: 'main', path: '/src' }],
    ['file', { owner: 'o', repo: 'r', ref: 'main' }],
    ['file', { owner: 'o', repo: 'r', ref: 'main', path: 'a//b' }],
    ['file', { owner: 'o', repo: 'r', ref: 'main', path: 'a/./b' }],
    ['file', { owner: 'o', repo: 'r', ref: 'main', path: 'a\u0000b' }],
    ['file', { owner: '../x', repo: 'r', ref: 'main', path: 'a' }],
    ['readme', { owner: 'o', repo: '..' }],
  ])('%s answers 400 invalid_input for %j, without calling GitHub', async (route, query) => {
    const log = countRequests()
    const response = await setup().get(route, query)
    log.stop()
    expect(response.status).toBe(400)
    expect((await errorOf(response)).code).toBe('invalid_input')
    expect(log.urls).toEqual([])
  })

  it('every route is GET only', async () => {
    const { router } = setup()
    for (const route of ['tree', 'file', 'readme']) {
      const post = await router(new Request(`${APP}/api/data/github/${route}?owner=o&repo=r`, { method: 'POST', headers: { Origin: APP } }))
      expect(post.status, route).toBe(405)
    }
  })
})

describe('GET /api/data/github/tree', () => {
  it('without path: the recursive tree of the ref, submodules dropped, private 1 h caching', async () => {
    const urls: string[] = []
    msw.use(
      http.get(`${GITHUB_API}/repos/maya/prompt-gallery/git/trees/*`, ({ request }) => {
        urls.push(request.url)
        return HttpResponse.json({
          sha: 'a'.repeat(40),
          truncated: false,
          tree: [
            { path: 'README.md', mode: '100644', type: 'blob', sha: 'b1', size: 120 },
            { path: 'src', mode: '040000', type: 'tree', sha: 'b2' },
            { path: 'src/index.ts', mode: '100644', type: 'blob', sha: 'b3', size: 512 },
            { path: 'vendor/lib', mode: '160000', type: 'commit', sha: 'b4' },
          ],
        })
      }),
    )
    const response = await setup().get('tree', { owner: 'maya', repo: 'prompt-gallery', ref: 'main' })
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('private, max-age=3600')
    expect(RepoTreeSchema.parse(await dataOf(response))).toEqual<RepoTree>({
      ref: 'main',
      sha: 'a'.repeat(40),
      truncated: false,
      entries: [
        { path: 'README.md', type: 'blob', size: 120 },
        { path: 'src', type: 'tree' },
        { path: 'src/index.ts', type: 'blob', size: 512 },
      ],
    })
    expect(new URL(urls[0]!).pathname).toBe('/repos/maya/prompt-gallery/git/trees/main')
    expect(new URL(urls[0]!).searchParams.get('recursive')).toBe('1')
  })

  it('passes truncated: true through (vercel/next.js seed fixture)', async () => {
    msw.use(...seedRepoHandlers(['vercel/next.js']))
    const tree = RepoTreeSchema.parse(await dataOf(await setup().get('tree', { owner: 'vercel', repo: 'next.js', ref: 'canary' })))
    expect(tree.truncated).toBe(true)
    expect(tree.entries.map((e) => e.path)).toContain('readme.md')
  })

  it('with path: one level of that folder, asked as ref:path, with full paths', async () => {
    const urls: string[] = []
    msw.use(...seedRepoHandlers(['mdn/dom-examples']))
    msw.events.on('request:start', ({ request }) => urls.push(request.url))
    const response = await setup().get('tree', { owner: 'mdn', repo: 'dom-examples', ref: 'main', path: 'abort-api' })
    msw.events.removeAllListeners('request:start')
    const tree = RepoTreeSchema.parse(await dataOf(response))
    expect(tree.entries).toEqual([
      { path: 'abort-api/index.html', type: 'blob', size: 3089 },
      { path: 'abort-api/sintel.mp4', type: 'blob', size: 92428590 },
    ])
    expect(new URL(urls[0]!).pathname).toBe('/repos/mdn/dom-examples/git/trees/main%3Aabort-api')
    expect(new URL(urls[0]!).searchParams.has('recursive')).toBe(false)
  })

  it("GitHub's 409 for an empty repository is an empty tree, not upstream_error", async () => {
    msw.use(
      http.get(`${GITHUB_API}/repos/maya/empty/git/trees/*`, () => HttpResponse.json({ message: 'Git Repository is empty.' }, { status: 409 })),
    )
    const response = await setup().get('tree', { owner: 'maya', repo: 'empty', ref: 'main' })
    expect(response.status).toBe(200)
    expect(RepoTreeSchema.parse(await dataOf(response))).toEqual({
      ref: 'main',
      sha: '4b825dc642cb6eb9a060e54bf8d69288fbee4904',
      truncated: false,
      entries: [],
    })
  })

  it('maps rate limits to 429 and a missing ref to 404, never cached', async () => {
    msw.use(
      http.get(`${GITHUB_API}/repos/o/limited/git/trees/*`, () =>
        HttpResponse.json({ message: 'API rate limit exceeded' }, { status: 403, headers: { 'x-ratelimit-remaining': '0' } }),
      ),
      http.get(`${GITHUB_API}/repos/o/r/git/trees/*`, () => HttpResponse.json({ message: 'Not Found' }, { status: 404 })),
    )
    const limited = await setup().get('tree', { owner: 'o', repo: 'limited', ref: 'main' })
    expect(limited.status).toBe(429)
    expect(limited.headers.get('Cache-Control')).toBe('no-store')
    const missing = await setup().get('tree', { owner: 'o', repo: 'r', ref: 'nope' })
    expect(missing.status).toBe(404)
    expect((await errorOf(missing)).code).toBe('not_found')
  })

  it('serves a repeat from its cache, and two parallel misses make one GitHub call', async () => {
    const upstream = vi.fn()
    msw.use(
      http.get(`${GITHUB_API}/repos/maya/prompt-gallery/git/trees/*`, async () => {
        upstream()
        await delay(30)
        return HttpResponse.json({ sha: 'c'.repeat(40), truncated: false, tree: [] })
      }),
    )
    const { get } = setup()
    const query = { owner: 'maya', repo: 'prompt-gallery', ref: 'c'.repeat(40) }
    const [a, b] = await Promise.all([get('tree', query), get('tree', query)])
    expect([a.status, b.status]).toEqual([200, 200])
    expect((await get('tree', { ...query, owner: 'Maya' })).status).toBe(200)
    expect(upstream).toHaveBeenCalledTimes(1)
  })
})

describe('GET /api/data/github/file', () => {
  const query = (path: string, ref = 'main') => ({ owner: 'maya', repo: 'prompt-gallery', ref, path })

  it('a text file: kind text with its content, the raw URL, private 1 h caching', async () => {
    msw.use(rawFile('src/index.ts', 'export const hi = "שלום"\n'))
    const response = await setup().get('file', query('src/index.ts'))
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('private, max-age=3600')
    expect(RepoFileSchema.parse(await dataOf(response))).toEqual({
      path: 'src/index.ts',
      size: new TextEncoder().encode('export const hi = "שלום"\n').byteLength,
      kind: 'text',
      content: 'export const hi = "שלום"\n',
      rawUrl: 'https://raw.githubusercontent.com/maya/prompt-gallery/main/src/index.ts',
    })
  })

  it('a 1,000,001-byte file is too_large with no content', async () => {
    msw.use(rawFile('big.txt', new Uint8Array(1_000_001).fill(97)))
    const file = RepoFileSchema.parse(await dataOf(await setup().get('file', query('big.txt'))))
    expect(file).toEqual({
      path: 'big.txt',
      size: 1_000_001,
      kind: 'too_large',
      rawUrl: 'https://raw.githubusercontent.com/maya/prompt-gallery/main/big.txt',
    })
  })

  it('a file of exactly 1,000,000 bytes is still text', async () => {
    msw.use(rawFile('edge.txt', new Uint8Array(1_000_000).fill(97)))
    const file = RepoFileSchema.parse(await dataOf(await setup().get('file', query('edge.txt'))))
    expect(file.kind).toBe('text')
    expect(file.content).toHaveLength(1_000_000)
  })

  it('a NUL byte in the first 8 KB is binary with no content; one after 8 KB is not', async () => {
    const early = new Uint8Array(9000).fill(97)
    early[8191] = 0
    const late = new Uint8Array(9000).fill(97)
    late[8192] = 0
    msw.use(rawFile('app.bin', early), rawFile('late.txt', late))
    const file = RepoFileSchema.parse(await dataOf(await setup().get('file', query('app.bin'))))
    expect(file).toEqual({ path: 'app.bin', size: 9000, kind: 'binary', rawUrl: expect.any(String) as unknown })
    expect(RepoFileSchema.parse(await dataOf(await setup().get('file', query('late.txt')))).kind).toBe('text')
  })

  it.each(['media/logo.svg', 'a.PNG', 'b.jpg', 'c.jpeg', 'd.gif', 'e.webp'])('%s is an image with no content', async (path) => {
    msw.use(rawFile(path, '<svg xmlns="http://www.w3.org/2000/svg"></svg>'))
    const file = RepoFileSchema.parse(await dataOf(await setup().get('file', query(path))))
    expect(file.kind).toBe('image')
    expect(file.content).toBeUndefined()
    expect(file.rawUrl).toBe(`https://raw.githubusercontent.com/maya/prompt-gallery/main/${path}`)
  })

  it('encodes the ref and path segments in rawUrl, and asks GitHub for that ref', async () => {
    const seen: string[] = []
    msw.use(
      http.get(`${GITHUB_API}/repos/maya/prompt-gallery/contents/*`, ({ request }) => {
        seen.push(request.url)
        return new HttpResponse('x')
      }),
    )
    const file = RepoFileSchema.parse(await dataOf(await setup().get('file', query('docs/my notes#1.md', 'feature/x'))))
    expect(file.rawUrl).toBe('https://raw.githubusercontent.com/maya/prompt-gallery/feature/x/docs/my%20notes%231.md')
    expect(file.path).toBe('docs/my notes#1.md')
    expect(new URL(seen[0]!).searchParams.get('ref')).toBe('feature/x')
  })

  it('a missing file, or a file in an empty repository, is 404 not_found', async () => {
    msw.use(
      http.get(`${GITHUB_API}/repos/maya/prompt-gallery/contents/gone.md`, () => HttpResponse.json({ message: 'Not Found' }, { status: 404 })),
      http.get(`${GITHUB_API}/repos/maya/empty/contents/a.md`, () => HttpResponse.json({ message: 'Git Repository is empty.' }, { status: 409 })),
    )
    for (const q of [query('gone.md'), { owner: 'maya', repo: 'empty', ref: 'main', path: 'a.md' }]) {
      const response = await setup().get('file', q)
      expect(response.status).toBe(404)
      expect((await errorOf(response)).code).toBe('not_found')
    }
  })

  it('two parallel misses make one GitHub call, and a repeat comes from the cache', async () => {
    const upstream = vi.fn()
    msw.use(
      http.get(`${GITHUB_API}/repos/maya/prompt-gallery/contents/a.ts`, async () => {
        upstream()
        await delay(30)
        return new HttpResponse('a')
      }),
    )
    const { get } = setup()
    await Promise.all([get('file', query('a.ts')), get('file', query('a.ts'))])
    expect((await get('file', query('a.ts'))).status).toBe(200)
    expect(upstream).toHaveBeenCalledTimes(1)
  })
})

describe('GET /api/data/github/readme', () => {
  it('sanitized HTML with absolute URLs and the README path, private 10 min caching', async () => {
    msw.use(
      http.get(`${GITHUB_API}/repos/maya/prompt-gallery/readme`, () =>
        HttpResponse.text(
          '<div id="readme" class="md" data-path="README.md"><article class="markdown-body"><p><img src="media/logo.svg" onerror="alert(1)"></p><script>alert(2)</script><a href="docs/a.md">a</a></article></div>',
        ),
      ),
    )
    const response = await setup().get('readme', { owner: 'maya', repo: 'prompt-gallery' })
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('private, max-age=600')
    const readme = ReadmeSchema.parse(await dataOf(response))
    expect(readme.path).toBe('README.md')
    expect(readme.html).toContain('src="https://raw.githubusercontent.com/maya/prompt-gallery/HEAD/media/logo.svg"')
    expect(readme.html).toContain('href="https://github.com/maya/prompt-gallery/blob/HEAD/docs/a.md"')
    expect(readme.html).not.toMatch(/<script|onerror|alert/)
  })

  it('a missing README is { html: null }, not an error; an empty repository too', async () => {
    msw.use(
      http.get(`${GITHUB_API}/repos/dana/cli-notes/readme`, () => HttpResponse.json({ message: 'Not Found' }, { status: 404 })),
      http.get(`${GITHUB_API}/repos/dana/empty/readme`, () => HttpResponse.json({ message: 'Git Repository is empty.' }, { status: 409 })),
    )
    for (const repo of ['cli-notes', 'empty']) {
      const response = await setup().get('readme', { owner: 'dana', repo })
      expect(response.status).toBe(200)
      expect(ReadmeSchema.parse(await dataOf(response))).toEqual({ html: null })
    }
  })

  it('a rate limit is 429 rate_limited', async () => {
    msw.use(http.get(`${GITHUB_API}/repos/o/r/readme`, () => HttpResponse.json({}, { status: 429 })))
    const response = await setup().get('readme', { owner: 'o', repo: 'r' })
    expect(response.status).toBe(429)
    expect((await errorOf(response)).code).toBe('rate_limited')
  })

  it('two parallel misses make one GitHub call', async () => {
    const upstream = vi.fn()
    msw.use(
      http.get(`${GITHUB_API}/repos/maya/prompt-gallery/readme`, async () => {
        upstream()
        await delay(30)
        return HttpResponse.text('<div data-path="README.md"><p>hi</p></div>')
      }),
    )
    const { get } = setup()
    await Promise.all([get('readme', { owner: 'maya', repo: 'prompt-gallery' }), get('readme', { owner: 'maya', repo: 'prompt-gallery' })])
    expect(upstream).toHaveBeenCalledTimes(1)
  })
})

describe('the seed-repo fixtures (SPEC §8.4)', () => {
  it('mirror every seed repo: metadata as in the seed snapshot, a tree and a README', () => {
    for (const seed of SEED_REPOS) {
      const { repo, tree, readme } = seedRepoFixture(`${seed.owner}/${seed.name}`)
      const snapshot = seed.ref.snapshot!
      expect(repo, seed.name).toMatchObject({
        full_name: `${seed.owner}/${seed.name}`,
        description: snapshot.description,
        stargazers_count: snapshot.stars,
        pushed_at: snapshot.pushedAt,
        default_branch: snapshot.defaultBranch,
        has_pages: seed.expect === 'pages',
      })
      expect(tree.tree.length, seed.name).toBeGreaterThan(0)
      expect(readme?.html, seed.name).toContain('data-path=')
    }
  })

  it.each(SEEDS)('%s: the tree and README routes answer from the fixtures', async (fullName) => {
    msw.use(...seedRepoHandlers(SEEDS))
    const [owner, repo] = fullName.split('/') as [string, string]
    const { get } = setup()
    const fixture = seedRepoFixture(fullName)
    const tree = RepoTreeSchema.parse(await dataOf(await get('tree', { owner, repo, ref: String(fixture.repo.default_branch) })))
    expect(tree.entries.length).toBeGreaterThan(0)
    const readme = ReadmeSchema.parse(await dataOf(await get('readme', { owner, repo })))
    expect(readme.path).toBe(fixture.readme!.path)
    expect(readme.html).not.toMatch(/ href="(?!https:|#)/)
  })
})
