// The GitHub REST client (PLAN M6.3, SPEC §8.5): headers, token use, ETags, error mapping. msw/node serves the API.
import { HttpResponse } from 'msw'
import { http } from 'msw/http'
import { describe, expect, it, vi } from 'vitest'
import { GITHUB_API, githubFixture, repoHandler } from '../_test/github.ts'
import { server as msw } from '../_test/setup.ts'
import { createGitHubClient, GitHubError } from './github.ts'

const codeOf = async (promise: Promise<unknown>) => {
  try {
    await promise
  } catch (error) {
    expect(error).toBeInstanceOf(GitHubError)
    return (error as GitHubError).code
  }
  throw new Error('expected a GitHubError')
}

describe('createGitHubClient', () => {
  it('getRepo returns the parsed repo, with is_template, and sends Accept and User-Agent', async () => {
    const seen: Request[] = []
    msw.use(repoHandler('repo-homepage', (request) => seen.push(request)))
    const repo = await createGitHubClient().getRepo('noam', 'todo-ai')
    expect(repo).toMatchObject({
      full_name: 'noam/todo-ai',
      html_url: 'https://github.com/noam/todo-ai',
      description: null,
      language: null,
      stargazers_count: 0,
      pushed_at: '2026-11-20T07:59:00Z',
      default_branch: 'trunk',
      homepage: 'https://x.vercel.app',
      has_pages: false,
      is_template: true,
    })
    expect(seen[0]!.headers.get('accept')).toBe('application/vnd.github+json')
    expect(seen[0]!.headers.get('user-agent')).toBe('PromptPit')
  })

  it('sends Authorization only when a token is set', async () => {
    const seen: Request[] = []
    msw.use(repoHandler('repo-plain', (request) => seen.push(request)))
    await createGitHubClient().getRepo('dana', 'cli-notes')
    await createGitHubClient({ token: '' }).getRepo('dana', 'cli-notes')
    await createGitHubClient({ token: 'tok_123' }).getRepo('dana', 'cli-notes')
    expect(seen.map((r) => r.headers.get('authorization'))).toEqual([null, null, 'Bearer tok_123'])
  })

  it('with a token, sends If-None-Match from the last ETag and reuses the body on 304', async () => {
    const body = githubFixture('repo-plain')
    const seen: (string | null)[] = []
    msw.use(
      http.get(`${GITHUB_API}/repos/dana/cli-notes`, ({ request }) => {
        seen.push(request.headers.get('if-none-match'))
        if (request.headers.get('if-none-match') === '"v1"') return new HttpResponse(null, { status: 304, headers: { ETag: '"v1"' } })
        return HttpResponse.json(body, { headers: { ETag: '"v1"' } })
      }),
    )
    const client = createGitHubClient({ token: 'tok_123' })
    await client.getRepo('dana', 'cli-notes')
    const again = await client.getRepo('dana', 'cli-notes')
    expect(again.full_name).toBe('dana/cli-notes')
    expect(seen).toEqual([null, '"v1"'])
  })

  it('keeps ETag bodies up to a total byte cap, evicting the oldest, and never a body over the cap', async () => {
    const seen: Record<string, (string | null)[]> = {}
    const bodies: Record<string, string> = { a: 'x'.repeat(40), b: 'y'.repeat(40), c: 'z'.repeat(40), big: 'w'.repeat(200) }
    msw.use(
      http.get(`${GITHUB_API}/repos/o/:name/readme`, ({ request, params }) => {
        const name = String(params.name)
        ;(seen[name] ??= []).push(request.headers.get('if-none-match'))
        if (request.headers.get('if-none-match') === `"${name}"`) return new HttpResponse(null, { status: 304, headers: { ETag: `"${name}"` } })
        return new HttpResponse(bodies[name], { headers: { ETag: `"${name}"` } })
      }),
    )
    // 100 bytes hold two 40-byte bodies; the third evicts the oldest.
    const client = createGitHubClient({ token: 'tok_123', etagCacheMaxBytes: 100 })
    for (const name of ['a', 'b', 'c', 'big']) await client.getReadmeHtml('o', name)
    for (const name of ['a', 'c', 'big']) await client.getReadmeHtml('o', name)
    expect(seen.a).toEqual([null, null])
    expect(seen.c).toEqual([null, '"c"'])
    expect(seen.big).toEqual([null, null])
  })

  it('never keeps raw file bodies for If-None-Match', async () => {
    const seen: (string | null)[] = []
    msw.use(
      http.get(`${GITHUB_API}/repos/o/r/contents/f.txt`, ({ request }) => {
        seen.push(request.headers.get('if-none-match'))
        return new HttpResponse('hello', { headers: { ETag: '"f"' } })
      }),
    )
    const client = createGitHubClient({ token: 'tok_123' })
    await client.getRawFile('o', 'r', 'main', 'f.txt')
    await client.getRawFile('o', 'r', 'main', 'f.txt')
    expect(seen).toEqual([null, null])
  })

  it('without a token, never sends If-None-Match', async () => {
    const seen: (string | null)[] = []
    msw.use(
      http.get(`${GITHUB_API}/repos/dana/cli-notes`, ({ request }) => {
        seen.push(request.headers.get('if-none-match'))
        return HttpResponse.json(githubFixture('repo-plain'), { headers: { ETag: '"v1"' } })
      }),
    )
    const client = createGitHubClient()
    await client.getRepo('dana', 'cli-notes')
    await client.getRepo('dana', 'cli-notes')
    expect(seen).toEqual([null, null])
  })

  it.each([
    [403, { 'x-ratelimit-remaining': '0' }, 'rate_limited'],
    [403, { 'retry-after': '60' }, 'rate_limited'],
    [429, { 'x-ratelimit-remaining': '0' }, 'rate_limited'],
    [429, {}, 'rate_limited'],
    [403, { 'x-ratelimit-remaining': '4999' }, 'upstream_error'],
    [404, {}, 'not_found'],
    [500, {}, 'upstream_error'],
    [451, {}, 'upstream_error'],
  ] as const)('maps HTTP %i %j to %s', async (status, headers, code) => {
    msw.use(http.get(`${GITHUB_API}/repos/o/r`, () => HttpResponse.json({ message: 'x' }, { status, headers })))
    expect(await codeOf(createGitHubClient().getRepo('o', 'r'))).toBe(code)
  })

  it('maps a network failure and an unexpected body to upstream_error, never naming the token', async () => {
    msw.use(http.get(`${GITHUB_API}/repos/o/down`, () => HttpResponse.error()))
    msw.use(http.get(`${GITHUB_API}/repos/o/odd`, () => HttpResponse.json({ full_name: 1 })))
    const client = createGitHubClient({ token: 'tok_secret' })
    for (const name of ['down', 'odd']) {
      const error = await client.getRepo('o', name).catch((e: unknown) => e)
      expect((error as GitHubError).code).toBe('upstream_error')
      expect(String((error as Error).message)).not.toContain('tok_secret')
    }
  })

  it('getTree asks for the recursive tree of a ref', async () => {
    const urls: string[] = []
    msw.use(
      http.get(`${GITHUB_API}/repos/maya/prompt-gallery/git/trees/:ref`, ({ request }) => {
        urls.push(request.url)
        return HttpResponse.json(githubFixture('tree'))
      }),
    )
    const tree = await createGitHubClient().getTree('maya', 'prompt-gallery', 'main', { recursive: true })
    expect(tree.truncated).toBe(false)
    expect(tree.tree.map((e) => [e.path, e.type, e.size])).toEqual([
      ['README.md', 'blob', 120],
      ['src', 'tree', undefined],
      ['src/index.ts', 'blob', 512],
    ])
    expect(new URL(urls[0]!).searchParams.get('recursive')).toBe('1')
  })

  it('getRawFile sends the raw media type and returns the bytes', async () => {
    const seen: Request[] = []
    msw.use(
      http.get(`${GITHUB_API}/repos/maya/prompt-gallery/contents/src/index.ts`, ({ request }) => {
        seen.push(request)
        return new HttpResponse('export {}\n')
      }),
    )
    const file = await createGitHubClient().getRawFile('maya', 'prompt-gallery', 'main', 'src/index.ts')
    expect(new TextDecoder().decode(file.bytes)).toBe('export {}\n')
    expect(file.size).toBe(10)
    expect(seen[0]!.headers.get('accept')).toBe('application/vnd.github.raw+json')
    expect(new URL(seen[0]!.url).searchParams.get('ref')).toBe('main')
  })

  it('getReadmeHtml sends the html media type, reads the path, and is null without a README', async () => {
    const seen: Request[] = []
    msw.use(
      http.get(`${GITHUB_API}/repos/maya/prompt-gallery/readme`, ({ request }) => {
        seen.push(request)
        return new HttpResponse('<div id="file" class="md" data-path="docs/README.md"><article><h1>Hi</h1></article></div>')
      }),
      http.get(`${GITHUB_API}/repos/dana/cli-notes/readme`, () => HttpResponse.json({ message: 'Not Found' }, { status: 404 })),
    )
    const client = createGitHubClient()
    const readme = await client.getReadmeHtml('maya', 'prompt-gallery')
    expect(readme).toEqual({ html: expect.stringContaining('<h1>Hi</h1>') as unknown, path: 'docs/README.md' })
    expect(seen[0]!.headers.get('accept')).toBe('application/vnd.github.html+json')
    expect(await client.getReadmeHtml('dana', 'cli-notes')).toBeNull()
  })

  it("maps GitHub's 409 for an empty repository to empty_repo", async () => {
    msw.use(
      http.get(`${GITHUB_API}/repos/o/empty/git/trees/:ref`, () =>
        HttpResponse.json({ message: 'Git Repository is empty.' }, { status: 409 }),
      ),
    )
    expect(await codeOf(createGitHubClient().getTree('o', 'empty', 'main'))).toBe('empty_repo')
  })

  /** A body of `count` chunks of `size` bytes, made on demand, that records how many were pulled and whether it was cancelled. */
  function chunkedBody(count: number, size: number) {
    const state = { pulls: 0, cancelled: false }
    const stream = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          state.pulls++
          if (state.pulls > count) return controller.close()
          controller.enqueue(new Uint8Array(size).fill(97))
        },
        cancel() {
          state.cancelled = true
        },
      },
      { highWaterMark: 0 },
    )
    return { stream, state }
  }

  it('getRawFile with maxBytes stops reading once the body is over the cap, and cancels the rest', async () => {
    // msw buffers a mocked body before fetch sees it, so fetch itself answers here, with the stream as it is.
    const { stream, state } = chunkedBody(50, 100)
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(stream))
    const file = await createGitHubClient().getRawFile('o', 'r', 'main', 'chunked.txt', { maxBytes: 1000 }).finally(() => fetchSpy.mockRestore())
    expect(file.complete).toBe(false)
    expect(file.bytes.byteLength).toBeGreaterThan(1000)
    expect(file.bytes.byteLength).toBeLessThanOrEqual(1000 + 100)
    expect(file.size).toBe(file.bytes.byteLength)
    expect(state.cancelled).toBe(true)
    expect(state.pulls).toBe(11)
  })

  it('getRawFile with maxBytes reads no body when Content-Length is already over the cap', async () => {
    const { stream, state } = chunkedBody(50, 100)
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(stream, { headers: { 'Content-Length': '5000' } }))
    const file = await createGitHubClient().getRawFile('o', 'r', 'main', 'big.txt', { maxBytes: 1000 }).finally(() => fetchSpy.mockRestore())
    expect(file).toMatchObject({ size: 5000, complete: false })
    expect(file.bytes.byteLength).toBe(0)
    expect(state.cancelled).toBe(true)
    expect(state.pulls).toBe(0)
  })

  it('getRawFile with maxBytes returns a body within the cap whole', async () => {
    msw.use(http.get(`${GITHUB_API}/repos/o/r/contents/small.txt`, () => new HttpResponse('abc')))
    const small = await createGitHubClient().getRawFile('o', 'r', 'main', 'small.txt', { maxBytes: 1000 })
    expect(small).toMatchObject({ size: 3, complete: true })
    expect(new TextDecoder().decode(small.bytes)).toBe('abc')
  })

  it('stops a request that hangs, as upstream_error', async () => {
    msw.use(http.get(`${GITHUB_API}/repos/o/slow`, () => new Promise<Response>(() => {})))
    expect(await codeOf(createGitHubClient({ timeoutMs: 50 }).getRepo('o', 'slow'))).toBe('upstream_error')
  })
})
