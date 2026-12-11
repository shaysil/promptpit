// The GitHub REST client (SPEC §8.5, §8.6): the one place the server calls api.github.com. Server-only.
// - `GITHUB_TOKEN` (passed in as `token`) goes only into the Authorization header: never into a message, log or URL.
// - With a token, the last ETag of each URL is kept and sent as If-None-Match; a 304 reuses the kept body (and costs no
//   quota). Without a token nothing is kept. The kept bodies are capped by total bytes (16 MiB by default, oldest out,
//   24 h each), and raw file bodies are never kept.
// - 404 is `not_found`; 429, or 403 with `x-ratelimit-remaining: 0` or `retry-after`, is `rate_limited`; anything else
//   that fails (status, network, timeout, an unexpected body) is `upstream_error`.
// The schemas cover only the fields PromptPit reads; GitHub's other fields are dropped.
import { z } from 'zod'

const API = 'https://api.github.com'
const USER_AGENT = 'PromptPit'
const ACCEPT_JSON = 'application/vnd.github+json'
const ACCEPT_HTML = 'application/vnd.github.html+json'
const ACCEPT_RAW = 'application/vnd.github.raw+json'
/** Total bytes of bodies kept for If-None-Match, by default. */
const ETAG_CACHE_MAX_BYTES = 16 * 1024 * 1024
const ETAG_TTL_MS = 24 * 3_600_000

export const GitHubRepoJsonSchema = z.object({
  name: z.string(),
  full_name: z.string(),
  owner: z.object({ login: z.string() }),
  html_url: z.string(),
  description: z.string().nullable(),
  language: z.string().nullable(),
  stargazers_count: z.number().int().nonnegative(),
  /** Null for a repo nobody has pushed to; `created_at` stands in. */
  pushed_at: z.string().nullable(),
  created_at: z.string(),
  default_branch: z.string(),
  /** GitHub sends `""` when the field was cleared. */
  homepage: z.string().nullable(),
  has_pages: z.boolean(),
  /** For the template market (later milestone). */
  is_template: z.boolean().default(false),
})
export type GitHubRepoJson = z.infer<typeof GitHubRepoJsonSchema>

export const GitHubTreeJsonSchema = z.object({
  sha: z.string(),
  truncated: z.boolean(),
  tree: z.array(
    z.object({
      path: z.string(),
      /** `blob`, `tree` or `commit` (a submodule). */
      type: z.string(),
      size: z.number().int().nonnegative().optional(),
    }),
  ),
})
export type GitHubTreeJson = z.infer<typeof GitHubTreeJsonSchema>

export type GitHubErrorCode = 'rate_limited' | 'not_found' | 'upstream_error'

/** A GitHub call that failed. The message names only the code. */
export class GitHubError extends Error {
  readonly code: GitHubErrorCode
  constructor(code: GitHubErrorCode, options?: { cause?: unknown }) {
    super(`GitHub request failed: ${code}`, options)
    this.name = 'GitHubError'
    this.code = code
  }
}

export interface GitHubClientOptions {
  /** `GITHUB_TOKEN`; an empty or missing token means unauthenticated calls (60 an hour per IP). */
  token?: string | undefined
  /** Per request, in ms (default 10,000). */
  timeoutMs?: number
  /** Total bytes of bodies kept for If-None-Match (default 16 MiB). */
  etagCacheMaxBytes?: number
}

export interface GitHubClient {
  getRepo(owner: string, repo: string): Promise<GitHubRepoJson>
  getTree(owner: string, repo: string, ref: string, opts?: { recursive?: boolean }): Promise<GitHubTreeJson>
  getRawFile(owner: string, repo: string, ref: string, path: string): Promise<{ bytes: Uint8Array; size: number }>
  getReadmeHtml(owner: string, repo: string): Promise<{ html: string; path: string } | null>
}

const seg = (value: string) => encodeURIComponent(value)
/** A path inside the repo, each segment encoded and the slashes kept. */
const repoPath = (path: string) => path.split('/').map(seg).join('/')

interface EtagEntry {
  etag: string
  bytes: Uint8Array
  expiresAt: number
}

/** ETag bodies by key, at most `maxBytes` in all: the oldest go first, and a body over the cap is never kept. */
function createEtagCache(maxBytes: number) {
  // A Map iterates in insertion order, so the first key is the oldest.
  const entries = new Map<string, EtagEntry>()
  let total = 0
  const remove = (key: string) => {
    const entry = entries.get(key)
    if (!entry) return
    entries.delete(key)
    total -= entry.bytes.byteLength
  }
  return {
    get(key: string): EtagEntry | undefined {
      const entry = entries.get(key)
      if (entry && Date.now() >= entry.expiresAt) {
        remove(key)
        return undefined
      }
      return entry
    },
    set(key: string, etag: string, bytes: Uint8Array): void {
      remove(key)
      if (bytes.byteLength > maxBytes) return
      entries.set(key, { etag, bytes, expiresAt: Date.now() + ETAG_TTL_MS })
      total += bytes.byteLength
      for (const oldest of entries.keys()) {
        if (total <= maxBytes) break
        remove(oldest)
      }
    },
  }
}

function isRateLimited(response: Response): boolean {
  if (response.status === 429) return true
  return response.status === 403 && (response.headers.get('x-ratelimit-remaining') === '0' || response.headers.has('retry-after'))
}

export function createGitHubClient(opts: GitHubClientOptions = {}): GitHubClient {
  const token = opts.token || undefined
  const timeoutMs = opts.timeoutMs ?? 10_000
  const etags = createEtagCache(opts.etagCacheMaxBytes ?? ETAG_CACHE_MAX_BYTES)

  /** The body of a successful GET, or a GitHubError. `keep: false` neither sends nor keeps an ETag. */
  async function get(path: string, accept: string, keep = true): Promise<Uint8Array> {
    const url = `${API}${path}`
    const headers = new Headers({ Accept: accept, 'User-Agent': USER_AGENT })
    if (token) headers.set('Authorization', `Bearer ${token}`)
    const key = `${accept} ${url}`
    const kept = token && keep ? etags.get(key) : undefined
    if (kept) headers.set('If-None-Match', kept.etag)

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      let response: Response
      try {
        response = await fetch(url, { headers, signal: controller.signal, redirect: 'follow' })
      } catch (error) {
        throw new GitHubError('upstream_error', { cause: error })
      }
      if (response.status === 304 && kept) {
        await response.body?.cancel()
        return kept.bytes
      }
      if (!response.ok) {
        await response.body?.cancel().catch(() => {})
        if (response.status === 404) throw new GitHubError('not_found')
        if (isRateLimited(response)) throw new GitHubError('rate_limited')
        throw new GitHubError('upstream_error')
      }
      let bytes: Uint8Array
      try {
        bytes = new Uint8Array(await response.arrayBuffer())
      } catch (error) {
        throw new GitHubError('upstream_error', { cause: error })
      }
      const etag = response.headers.get('etag')
      if (token && keep && etag) etags.set(key, etag, bytes)
      return bytes
    } finally {
      clearTimeout(timer)
    }
  }

  async function getJson<T>(path: string, schema: z.ZodType<T>): Promise<T> {
    const bytes = await get(path, ACCEPT_JSON)
    let raw: unknown
    try {
      raw = JSON.parse(new TextDecoder().decode(bytes))
    } catch (error) {
      throw new GitHubError('upstream_error', { cause: error })
    }
    const parsed = schema.safeParse(raw)
    if (!parsed.success) throw new GitHubError('upstream_error')
    return parsed.data
  }

  return {
    getRepo(owner, repo) {
      return getJson(`/repos/${seg(owner)}/${seg(repo)}`, GitHubRepoJsonSchema)
    },

    getTree(owner, repo, ref, treeOpts = {}) {
      const query = treeOpts.recursive ? '?recursive=1' : ''
      return getJson(`/repos/${seg(owner)}/${seg(repo)}/git/trees/${repoPath(ref)}${query}`, GitHubTreeJsonSchema)
    },

    async getRawFile(owner, repo, ref, path) {
      // Raw files can be large: their bodies are never kept.
      const bytes = await get(`/repos/${seg(owner)}/${seg(repo)}/contents/${repoPath(path)}?ref=${seg(ref)}`, ACCEPT_RAW, false)
      return { bytes, size: bytes.byteLength }
    },

    async getReadmeHtml(owner, repo) {
      let bytes: Uint8Array
      try {
        bytes = await get(`/repos/${seg(owner)}/${seg(repo)}/readme`, ACCEPT_HTML)
      } catch (error) {
        if (error instanceof GitHubError && error.code === 'not_found') return null
        throw error
      }
      const html = new TextDecoder().decode(bytes)
      // GitHub wraps the rendered README in an element whose data-path names the file.
      const path = /\sdata-path="([^"]+)"/.exec(html)?.[1] ?? 'README.md'
      return { html, path }
    },
  }
}
