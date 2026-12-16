// GET /api/data/github/repo (PLAN M6.3, SPEC §6.5.2, §8.5; Review focus 4), mounted in the data router. The session is a
// stub auth (no database); GitHub and the Pages sites are msw handlers, so nothing reaches the network.
import { delay, HttpResponse } from 'msw'
import { http } from 'msw/http'
import { describe, expect, it, vi } from 'vitest'
import { RepoInfoSchema, type RepoInfo } from '../../shared/api.ts'
import type { Auth } from '../_auth/auth.ts'
import { createRouter } from '../_data/router.ts'
import type { RouteDeps } from '../_data/routes/deps.ts'
import { createDataRoutes } from '../_data/routes/index.ts'
import { GITHUB_API, githubFixture, repoHandler } from '../_test/github.ts'
import { server as msw } from '../_test/setup.ts'

const APP = 'https://app.test'

function setup(opts: { signedIn?: boolean; token?: string } = {}) {
  const getSession = vi.fn(async () =>
    opts.signedIn === false ? null : { user: { id: 'u1', email: 'a@x.io', role: 'user', banned: false, emailVerified: true } },
  )
  const deps: RouteDeps = {
    db: () => {
      throw new Error('db opened')
    },
    auth: () => ({ api: { getSession } }) as unknown as Auth,
    githubToken: () => opts.token,
  }
  const router = createRouter(createDataRoutes(deps))
  const repo = (owner: string, name: string) =>
    router(new Request(`${APP}/api/data/github/repo?owner=${encodeURIComponent(owner)}&repo=${encodeURIComponent(name)}`))
  return { router, repo }
}

const errorOf = async (response: Response) => ((await response.json()) as { error: { code: string } }).error
const dataOf = async (response: Response) => RepoInfoSchema.parse(((await response.json()) as { data: unknown }).data)

function countRequests() {
  const urls: string[] = []
  const listener = ({ request }: { request: Request }) => urls.push(request.url)
  msw.events.on('request:start', listener)
  return { urls, stop: () => msw.events.removeListener('request:start', listener) }
}

describe('GET /api/data/github/repo', () => {
  it('answers 401 without a session, and GitHub is not called', async () => {
    const log = countRequests()
    const response = await setup({ signedIn: false }).repo('maya', 'prompt-gallery')
    log.stop()
    expect(response.status).toBe(401)
    expect((await errorOf(response)).code).toBe('unauthenticated')
    expect(log.urls).toEqual([])
  })

  it('has_pages with the Pages URL redirecting to a custom domain: live is the final URL, source pages; private 600 s caching', async () => {
    msw.use(
      repoHandler('repo-pages'),
      http.get('https://maya.github.io/prompt-gallery/', () => HttpResponse.redirect('https://gallery.example/', 301)),
      http.get('https://gallery.example/', () => new HttpResponse('<html></html>', { headers: { 'Content-Type': 'text/html' } })),
    )
    const response = await setup().repo('maya', 'prompt-gallery')
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('private, max-age=600')
    expect(await dataOf(response)).toEqual<RepoInfo>({
      owner: 'maya',
      name: 'prompt-gallery',
      fullName: 'maya/prompt-gallery',
      url: 'https://github.com/maya/prompt-gallery',
      description: 'A gallery of prompts and what they built',
      language: 'TypeScript',
      stars: 42,
      pushedAt: '2026-12-01T09:30:00Z',
      defaultBranch: 'main',
      homepage: null, // GitHub's "" is null
      hasPages: true,
      live: { url: 'https://gallery.example/', source: 'pages' },
    })
  })

  it('says isTemplate for a template repository only (the field is absent otherwise)', async () => {
    msw.use(repoHandler({ ...githubFixture('repo-plain'), is_template: true }))
    expect((await dataOf(await setup().repo('dana', 'cli-notes'))).isTemplate).toBe(true)
    msw.use(repoHandler({ ...githubFixture('repo-plain'), is_template: false }))
    expect(await dataOf(await setup().repo('dana', 'cli-notes'))).not.toHaveProperty('isTemplate')
  })

  it('has_pages false with homepage https://x.vercel.app: source homepage', async () => {
    msw.use(repoHandler('repo-homepage'))
    const info = await dataOf(await setup().repo('noam', 'todo-ai'))
    expect(info.homepage).toBe('https://x.vercel.app')
    expect(info.live).toEqual({ url: 'https://x.vercel.app', source: 'homepage' })
  })

  it('neither Pages nor a homepage: live is null (and a repo nobody pushed to shows its creation time)', async () => {
    msw.use(repoHandler('repo-plain'))
    const info = await dataOf(await setup().repo('dana', 'cli-notes'))
    expect(info.live).toBeNull()
    expect(info.homepage).toBeNull()
    expect(info.pushedAt).toBe('2026-02-02T12:00:00Z')
  })

  it('a homepage that is not an http(s) address is null', async () => {
    msw.use(repoHandler({ ...githubFixture('repo-plain'), homepage: 'javascript:alert(1)' }))
    const info = await dataOf(await setup().repo('dana', 'cli-notes'))
    expect(info.homepage).toBeNull()
    expect(info.live).toBeNull()
  })

  it('the repo maya.github.io is confirmed at https://maya.github.io/', async () => {
    const pages = vi.fn()
    msw.use(
      repoHandler('repo-user-site'),
      http.get('https://maya.github.io/', () => {
        pages()
        return new HttpResponse('<html></html>', { headers: { 'Content-Type': 'text/html' } })
      }),
    )
    const info = await dataOf(await setup().repo('maya', 'maya.github.io'))
    expect(info.live).toEqual({ url: 'https://maya.github.io/', source: 'pages' })
    expect(pages).toHaveBeenCalledTimes(1)
  })

  it('has_pages with a Pages site that answers 404 falls back to nothing', async () => {
    msw.use(repoHandler('repo-pages'), http.get('https://maya.github.io/prompt-gallery/', () => new HttpResponse('', { status: 404 })))
    expect((await dataOf(await setup().repo('maya', 'prompt-gallery'))).live).toBeNull()
  })

  it('a renamed or transferred repo (301 to /repositories/:id) answers with the new owner and name, and their Pages URL', async () => {
    const moved = {
      ...githubFixture('repo-pages'),
      name: 'prompt-board',
      full_name: 'maya-labs/prompt-board',
      owner: { login: 'maya-labs' },
      html_url: 'https://github.com/maya-labs/prompt-board',
    }
    const pages: string[] = []
    msw.use(
      http.get(`${GITHUB_API}/repos/maya/prompt-gallery`, () =>
        HttpResponse.json(
          { message: 'Moved Permanently', url: `${GITHUB_API}/repositories/101` },
          { status: 301, headers: { Location: `${GITHUB_API}/repositories/101` } },
        ),
      ),
      http.get(`${GITHUB_API}/repositories/101`, () => HttpResponse.json(moved)),
      http.get('https://maya-labs.github.io/prompt-board/', ({ request }) => {
        pages.push(request.url)
        return new HttpResponse('<html></html>', { headers: { 'Content-Type': 'text/html' } })
      }),
    )
    const info = await dataOf(await setup().repo('maya', 'prompt-gallery'))
    expect(info).toMatchObject({
      owner: 'maya-labs',
      name: 'prompt-board',
      fullName: 'maya-labs/prompt-board',
      url: 'https://github.com/maya-labs/prompt-board',
      live: { url: 'https://maya-labs.github.io/prompt-board/', source: 'pages' },
    })
    expect(pages).toEqual(['https://maya-labs.github.io/prompt-board/'])
  })

  it('GitHub 403 with x-ratelimit-remaining: 0 is 429 rate_limited, not cached', async () => {
    msw.use(
      http.get(`${GITHUB_API}/repos/maya/prompt-gallery`, () =>
        HttpResponse.json({ message: 'API rate limit exceeded' }, { status: 403, headers: { 'x-ratelimit-remaining': '0' } }),
      ),
    )
    const response = await setup().repo('maya', 'prompt-gallery')
    expect(response.status).toBe(429)
    expect((await errorOf(response)).code).toBe('rate_limited')
    expect(response.headers.get('Cache-Control')).toBe('no-store')
  })

  it('a missing (or renamed-away) repo is 404 not_found', async () => {
    msw.use(http.get(`${GITHUB_API}/repos/maya/gone`, () => HttpResponse.json({ message: 'Not Found' }, { status: 404 })))
    const response = await setup().repo('maya', 'gone')
    expect(response.status).toBe(404)
    expect((await errorOf(response)).code).toBe('not_found')
  })

  it('a GitHub failure is 502 upstream_error', async () => {
    msw.use(http.get(`${GITHUB_API}/repos/maya/broken`, () => HttpResponse.json({ message: 'boom' }, { status: 500 })))
    const response = await setup().repo('maya', 'broken')
    expect(response.status).toBe(502)
    expect((await errorOf(response)).code).toBe('upstream_error')
  })

  it('sends Authorization only when GITHUB_TOKEN is set', async () => {
    const auth: (string | null)[] = []
    msw.use(repoHandler('repo-plain', (request) => auth.push(request.headers.get('authorization'))))
    await setup().repo('dana', 'cli-notes')
    await setup({ token: 'tok_route' }).repo('dana', 'cli-notes')
    expect(auth).toEqual([null, 'Bearer tok_route'])
  })

  it.each([
    ['../x', 'r'],
    ['', 'r'],
    ['a'.repeat(40), 'r'],
    ['o_o', 'r'],
    ['o', ''],
    ['o', '..'],
    ['o', '.'],
    ['o', 'a/b'],
    ['o', 'r'.repeat(101)],
  ])('answers 400 invalid_input for owner=%j repo=%j, without calling GitHub', async (owner, name) => {
    const log = countRequests()
    const response = await setup().repo(owner, name)
    log.stop()
    expect(response.status).toBe(400)
    expect((await errorOf(response)).code).toBe('invalid_input')
    expect(log.urls).toEqual([])
  })

  it('serves a repeat from its cache, any letter case, and two parallel misses make one GitHub call', async () => {
    const upstream = vi.fn()
    msw.use(
      http.get(`${GITHUB_API}/repos/:owner/:repo`, async () => {
        upstream()
        await delay(30)
        return HttpResponse.json(githubFixture('repo-plain'))
      }),
    )
    const { repo } = setup()
    const [a, b] = await Promise.all([repo('dana', 'cli-notes'), repo('dana', 'cli-notes')])
    expect(a.status).toBe(200)
    expect(b.status).toBe(200)
    expect((await dataOf(await repo('Dana', 'CLI-notes'))).fullName).toBe('dana/cli-notes')
    expect(upstream).toHaveBeenCalledTimes(1)
  })

  it('is GET only', async () => {
    const { router } = setup()
    const post = await router(new Request(`${APP}/api/data/github/repo?owner=o&repo=r`, { method: 'POST', headers: { Origin: APP } }))
    expect(post.status).toBe(405)
  })
})
