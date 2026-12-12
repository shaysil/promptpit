// The fixture mode of the embed check and the link preview (PLAN M6.5, SPEC §8.7): with `PP_GITHUB_FIXTURES=1` (local
// e2e) neither route fetches the site. The embed check answers the verdict recorded for a seed repo's live site (else
// unreachable), the link preview a preview built from the hostname. A deployed server refuses the flag. The shared
// msw server errors on any request, and the tests check that none is made.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EmbedCheckSchema, LinkPreviewSchema } from '../../shared/api.ts'
import type { Auth } from '../_auth/auth.ts'
import { createRouter } from '../_data/router.ts'
import type { RouteDeps } from '../_data/routes/deps.ts'
import { createDataRoutes } from '../_data/routes/index.ts'
import { serverEnv } from '../_lib/env.ts'
import { server as msw } from '../_test/setup.ts'

const APP = 'https://app.test'
const DEPLOYED = {
  RENDER: 'true',
  DATABASE_URL: 'postgres://u:p@ep-x.neon.tech/db',
  BETTER_AUTH_SECRET: 's'.repeat(32),
  BETTER_AUTH_URL: APP,
  PP_GITHUB_FIXTURES: '1',
}

function setup(source: Record<string, string | undefined>) {
  const getSession = vi.fn(async () => ({ user: { id: 'u1', email: 'a@x.io', role: 'user', banned: false, emailVerified: true } }))
  const deps: RouteDeps = {
    db: () => {
      throw new Error('db opened')
    },
    auth: () => ({ api: { getSession } }) as unknown as Auth,
    env: () => serverEnv(source),
  }
  const router = createRouter(createDataRoutes(deps))
  const get = (path: string, url: string) => router(new Request(`${APP}/api/data/${path}?url=${encodeURIComponent(url)}`))
  return { embedCheck: (url: string) => get('embed-check', url), linkPreview: (url: string) => get('link-preview', url) }
}

const dataOf = async (response: Response) => {
  expect(response.status).toBe(200)
  return ((await response.json()) as { data: unknown }).data
}

const urls: string[] = []
const listener = ({ request }: { request: Request }) => urls.push(request.url)
beforeEach(() => {
  urls.length = 0
  msw.events.on('request:start', listener)
})
afterEach(() => {
  msw.events.removeListener('request:start', listener)
  expect(urls).toEqual([])
})

describe('GET /api/data/embed-check with PP_GITHUB_FIXTURES=1', () => {
  const { embedCheck } = setup({ PP_GITHUB_FIXTURES: '1' })

  it.each([
    ['https://mdn.github.io/dom-examples/', { embeddable: true, finalUrl: 'https://mdn.github.io/dom-examples/' }],
    ['https://vite.dev/', { embeddable: true, finalUrl: 'https://vite.dev/' }],
    ['https://vite.dev', { embeddable: true, finalUrl: 'https://vite.dev/' }],
    ['https://nextjs.org/', { embeddable: false, reason: 'x-frame-options', finalUrl: 'https://nextjs.org/' }],
  ])('%s answers the recorded verdict of its seed repo', async (url, verdict) => {
    const body = await dataOf(await embedCheck(url))
    expect(EmbedCheckSchema.parse(body)).toEqual(verdict)
  })

  it('any other site is unreachable, not cached, and nothing is fetched', async () => {
    const response = await embedCheck('https://site.test/app')
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(await dataOf(response)).toEqual({ embeddable: false, reason: 'unreachable' })
  })
})

describe('GET /api/data/link-preview with PP_GITHUB_FIXTURES=1', () => {
  const { linkPreview } = setup({ PP_GITHUB_FIXTURES: '1' })

  it('answers a preview built from the hostname, under the pasted address, with nothing fetched', async () => {
    const body = LinkPreviewSchema.parse(await dataOf(await linkPreview('https://blog.example.com/post#part')))
    expect(body).toMatchObject({ url: 'https://blog.example.com/post#part', title: 'blog.example.com', siteName: 'blog.example.com' })
    expect(Number.isNaN(Date.parse(body.fetchedAt))).toBe(false)
  })

  it('answers the two sample sites with a full card, each valid for a post to store', async () => {
    const english = LinkPreviewSchema.parse(await dataOf(await linkPreview('https://articles.example.com/prompt-patterns')))
    expect(english).toMatchObject({
      url: 'https://articles.example.com/prompt-patterns',
      title: 'Ten prompt patterns that work',
      siteName: 'Example Articles',
      image: 'https://articles.example.com/cover.png',
    })
    const hebrew = LinkPreviewSchema.parse(await dataOf(await linkPreview('https://maamar.example.com/')))
    expect(hebrew).toMatchObject({ title: 'עשרה דפוסי פרומפט שעובדים', siteName: 'מאמרים לדוגמה' })
    expect(hebrew.image).toBeUndefined()
  })

  it('still refuses a GitHub repo (it has its own card)', async () => {
    expect((await linkPreview('https://github.com/octocat/Hello-World')).status).toBe(400)
  })
})

describe('a deployed server with PP_GITHUB_FIXTURES=1', () => {
  it('refuses the flag: both routes fail and nothing is fetched', async () => {
    expect(() => serverEnv(DEPLOYED)).toThrow('PP_GITHUB_FIXTURES')
    const { embedCheck, linkPreview } = setup(DEPLOYED)
    expect((await embedCheck('https://vite.dev/')).status).toBe(500)
    expect((await linkPreview('https://blog.example.com/')).status).toBe(500)
  })
})
