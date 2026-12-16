// The fixture GitHub client (PLAN M6.5): answers from api/_test/fixtures/github/seed/ and never reaches the network
// (the shared msw server errors on any request, and none is seen).
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { server as msw } from '../_test/setup.ts'
import { confirmFixtureLiveUrl, createFixtureGitHubClient } from './github-fixtures.ts'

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

const client = createFixtureGitHubClient()
const codeOf = (promise: Promise<unknown>) => promise.then(() => 'ok', (error: { code?: string }) => error.code)

describe('createFixtureGitHubClient', () => {
  it('answers a seed repo (any letter case) with its recorded metadata', async () => {
    expect(await client.getRepo('MDN', 'Dom-Examples')).toMatchObject({ full_name: 'mdn/dom-examples', has_pages: true })
    expect(await client.getRepo('octocat', 'Hello-World')).toMatchObject({ homepage: '', has_pages: false })
  })

  it('answers the seed template repository (MK.16) with is_template true, and the seed repos with false', async () => {
    expect(await client.getRepo('actions', 'typescript-action')).toMatchObject({ full_name: 'actions/typescript-action', is_template: true, has_pages: false })
    expect((await client.getTree('actions', 'typescript-action', 'main')).tree.length).toBeGreaterThan(0)
    expect(await client.getReadmeHtml('actions', 'typescript-action')).toMatchObject({ path: 'README.md' })
    expect(await client.getRepo('mdn', 'dom-examples')).toMatchObject({ is_template: false })
  })

  it('fixture/rate-limited is rate_limited; fixture/missing and any other repo are not_found', async () => {
    expect(await codeOf(client.getRepo('fixture', 'rate-limited'))).toBe('rate_limited')
    expect(await codeOf(client.getTree('fixture', 'rate-limited', 'main'))).toBe('rate_limited')
    expect(await codeOf(client.getRepo('fixture', 'missing'))).toBe('not_found')
    expect(await codeOf(client.getRepo('someone', 'else'))).toBe('not_found')
  })

  it('fixture/empty has metadata, an empty repository tree (409) and no README', async () => {
    expect(await client.getRepo('fixture', 'empty')).toMatchObject({ full_name: 'fixture/empty' })
    expect(await codeOf(client.getTree('fixture', 'empty', 'main', { recursive: true }))).toBe('empty_repo')
    expect(await codeOf(client.getReadmeHtml('fixture', 'empty'))).toBe('empty_repo')
  })

  it('serves the recursive tree, one level for ref:path, files of the tree and the README', async () => {
    const all = await client.getTree('mdn', 'dom-examples', 'main', { recursive: true })
    expect(all.tree.some((e) => e.path.startsWith('abort-api/'))).toBe(true)
    const dir = await client.getTree('mdn', 'dom-examples', 'main:abort-api')
    expect(dir.tree.length).toBeGreaterThan(0)
    expect(dir.tree.every((e) => !e.path.includes('/'))).toBe(true)
    const blob = all.tree.find((e) => e.type === 'blob')!
    expect((await client.getRawFile('mdn', 'dom-examples', 'main', blob.path)).complete).toBe(true)
    expect(await codeOf(client.getRawFile('mdn', 'dom-examples', 'main', 'nope.ts'))).toBe('not_found')
    expect((await client.getReadmeHtml('mdn', 'dom-examples'))?.html).toContain('data-path=')
  })

  it('confirms the Pages site of a fixture repo with Pages, and nothing else', async () => {
    expect(await confirmFixtureLiveUrl('https://mdn.github.io/dom-examples/')).toBe('https://mdn.github.io/dom-examples/')
    expect(await confirmFixtureLiveUrl('https://vitejs.github.io/vite/')).toBeNull()
    expect(await confirmFixtureLiveUrl('https://evil.example/')).toBeNull()
  })
})
