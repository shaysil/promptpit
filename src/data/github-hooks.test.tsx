// The proxy-route hooks (PLAN M6.5, M7.2, SPEC §6.5, §6.6): GitHub, embed check, link preview. msw serves the routes; nothing reaches the network.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import { http } from 'msw/http'
import type { ReactNode } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { RepoInfo } from '@shared/api.ts'
import { ApiClientError } from './api-client'
import { useRepoInfo } from './hooks'
import { useEmbedCheck, useLinkPreview, useReadme, useRepoFile, useRepoTree } from './github-hooks'
import { data, failure, record, server, type Seen } from './http/test-server'

const INFO: RepoInfo = {
  owner: 'mdn',
  name: 'dom-examples',
  fullName: 'mdn/dom-examples',
  url: 'https://github.com/mdn/dom-examples',
  description: 'Examples',
  language: 'JavaScript',
  stars: 4055,
  pushedAt: '2026-11-18T07:50:22Z',
  defaultBranch: 'main',
  homepage: null,
  hasPages: true,
  live: { url: 'https://mdn.github.io/dom-examples/', source: 'pages' },
}

let queryClient: QueryClient
let seen: Seen[]

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterAll(() => server.close())
beforeEach(() => {
  queryClient = new QueryClient()
  seen = record()
})
afterEach(() => {
  queryClient.clear()
  server.resetHandlers()
  server.events.removeAllListeners()
})

const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
const render = <T,>(hook: () => T) => renderHook(hook, { wrapper })
const paths = (prefix: string) => seen.filter((s) => s.path.startsWith(prefix)).map((s) => s.path)

describe('useRepoInfo', () => {
  it('reads /api/data/github/repo and keeps the answer fresh for 10 minutes', async () => {
    server.use(http.get('*/api/data/github/repo', () => data(INFO)))
    const first = render(() => useRepoInfo('mdn', 'dom-examples'))
    await waitFor(() => expect(first.result.current.data).toEqual(INFO))
    expect(paths('/api/data/github/repo')).toEqual(['/api/data/github/repo?owner=mdn&repo=dom-examples'])
    const state = queryClient.getQueryCache().findAll({ queryKey: ['github', 'repo'] })[0]!
    expect((state.options as { staleTime?: number }).staleTime).toBe(600_000)
    // Another card for the same repo (any letter case) reads the cache.
    const second = render(() => useRepoInfo('MDN', 'Dom-Examples'))
    expect(second.result.current.data).toEqual(INFO)
    expect(paths('/api/data/github/repo')).toHaveLength(1)
  })

  it('does not retry rate_limited', async () => {
    server.use(http.get('*/api/data/github/repo', () => failure(429, 'rate_limited')))
    const { result } = render(() => useRepoInfo('mdn', 'dom-examples'))
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.error).toBeInstanceOf(ApiClientError)
    expect(result.current.error?.code).toBe('rate_limited')
    expect(paths('/api/data/github/repo')).toHaveLength(1)
  })

  it('does not retry a missing repo either: 404 is an answer', async () => {
    server.use(http.get('*/api/data/github/repo', () => failure(404, 'not_found')))
    const { result } = render(() => useRepoInfo('fixture', 'missing'))
    await waitFor(() => expect(result.current.error?.code).toBe('not_found'))
    expect(paths('/api/data/github/repo')).toHaveLength(1)
  })

  it('does not retry a conflict (409)', async () => {
    server.use(http.get('*/api/data/github/repo', () => failure(409, 'conflict')))
    const { result } = render(() => useRepoInfo('mdn', 'dom-examples'))
    await waitFor(() => expect(result.current.error?.code).toBe('conflict'))
    expect(paths('/api/data/github/repo')).toHaveLength(1)
  })

  it('retries an upstream error once', async () => {
    server.use(http.get('*/api/data/github/repo', () => failure(502, 'upstream_error')))
    const { result } = render(() => useRepoInfo('mdn', 'dom-examples'))
    await waitFor(() => expect(result.current.error?.code).toBe('upstream_error'), { timeout: 4000 })
    expect(paths('/api/data/github/repo')).toHaveLength(2)
  })

  it('sends nothing without an owner and a name', () => {
    render(() => useRepoInfo('', ''))
    expect(paths('/api/data/github')).toEqual([])
  })
})

describe('the code and live-site hooks', () => {
  it('useRepoTree reads the tree, with a path when given', async () => {
    const tree = { ref: 'main', sha: 'abc', truncated: false, entries: [{ path: 'src/a.ts', type: 'blob', size: 3 }] }
    server.use(http.get('*/api/data/github/tree', () => data(tree)))
    const { result } = render(() => useRepoTree('o', 'r', 'main', 'src'))
    await waitFor(() => expect(result.current.data).toEqual(tree))
    expect(paths('/api/data/github/tree')).toEqual(['/api/data/github/tree?owner=o&repo=r&ref=main&path=src'])
  })

  it('useRepoFile waits for a path, then reads the file', async () => {
    const file = { path: 'a.ts', size: 3, kind: 'text', content: 'x;\n', rawUrl: 'https://raw.githubusercontent.com/o/r/main/a.ts' }
    server.use(http.get('*/api/data/github/file', () => data(file)))
    const { result, rerender } = renderHook(({ path }: { path: string | undefined }) => useRepoFile('o', 'r', 'main', path), {
      wrapper,
      initialProps: { path: undefined as string | undefined },
    })
    expect(result.current.fetchStatus).toBe('idle')
    expect(paths('/api/data/github/file')).toEqual([])
    rerender({ path: 'a.ts' })
    await waitFor(() => expect(result.current.data).toEqual(file))
    expect(paths('/api/data/github/file')).toEqual(['/api/data/github/file?owner=o&repo=r&ref=main&path=a.ts'])
  })

  it('useReadme reads the README, null html for none', async () => {
    server.use(http.get('*/api/data/github/readme', () => data({ html: null })))
    const { result } = render(() => useReadme('fixture', 'empty'))
    await waitFor(() => expect(result.current.data).toEqual({ html: null }))
  })

  it('useEmbedCheck waits for a URL, then checks it', async () => {
    server.use(http.get('*/api/data/embed-check', () => data({ embeddable: false, reason: 'x-frame-options', finalUrl: 'https://nextjs.org/' })))
    const idle = render(() => useEmbedCheck(undefined))
    expect(idle.result.current.fetchStatus).toBe('idle')
    const { result } = render(() => useEmbedCheck('https://nextjs.org'))
    await waitFor(() => expect(result.current.data?.embeddable).toBe(false))
    expect(paths('/api/data/embed-check')).toEqual(['/api/data/embed-check?url=https%3A%2F%2Fnextjs.org'])
  })

  it('useLinkPreview waits for a URL, reads the preview once per address and does not retry a refusal', async () => {
    const preview = { url: 'https://site.test/a', title: 'A page', fetchedAt: '2026-12-12T10:00:00.000Z' }
    server.use(http.get('*/api/data/link-preview', () => data(preview)))
    const idle = render(() => useLinkPreview(undefined))
    expect(idle.result.current.fetchStatus).toBe('idle')
    const first = render(() => useLinkPreview('https://site.test/a'))
    await waitFor(() => expect(first.result.current.data).toEqual(preview))
    // Another composer or card for the same address reads the cache.
    const second = render(() => useLinkPreview('https://site.test/a'))
    expect(second.result.current.data).toEqual(preview)
    expect(paths('/api/data/link-preview')).toEqual(['/api/data/link-preview?url=https%3A%2F%2Fsite.test%2Fa'])

    server.use(http.get('*/api/data/link-preview', () => failure(400, 'blocked_url')))
    const blocked = render(() => useLinkPreview('http://127.0.0.1/'))
    await waitFor(() => expect(blocked.result.current.error?.code).toBe('blocked_url'))
    expect(paths('/api/data/link-preview')).toHaveLength(2)
  })

  it('a reply that does not fit the schema is server_error', async () => {
    server.use(http.get('*/api/data/github/readme', () => data({ html: 5 })))
    const { result } = render(() => useReadme('o', 'r'))
    await waitFor(() => expect(result.current.error?.code).toBe('server_error'), { timeout: 4000 })
  })
})
