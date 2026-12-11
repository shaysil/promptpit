// The code viewer's GitHub routes (SPEC §6.5.4, §8.5), mounted in the data router (PLAN M6, 2026-12-11), session
// required, GET only:
// - GET /api/data/github/tree?owner&repo&ref&path?   the recursive tree (`truncated` passed through), or one level of
//   `path`. Private 1 h; the key is the ref as asked, so a commit SHA is its own key.
// - GET /api/data/github/file?owner&repo&ref&path    text, or an image / binary / too_large marker with no content.
//   Private 1 h. At most about 1 MB of a file is ever read.
// - GET /api/data/github/readme?owner&repo           GitHub's rendered README, sanitized, with absolute URLs; a repo
//   with no README is `{ html: null }`. Private 10 min.
// Each route has its own in-memory LRU, and parallel misses share one GitHub call. Server-only (`GITHUB_TOKEN`).
import { z } from 'zod'
import type { Readme, RepoFile, RepoTree } from '../../shared/api.ts'
import { requireSession } from '../_auth/session.ts'
import { createCachedLoader } from '../_lib/cache.ts'
import { serverEnv } from '../_lib/env.ts'
import { createGitHubClient, GitHubError, type GitHubClient, type GitHubTreeJson } from '../_lib/github.ts'
import { apiError, json, parseQuery } from '../_lib/http.ts'
import { processReadmeHtml } from '../_lib/readme-html.ts'
import type { Route } from '../_data/router.ts'
import type { RouteDeps } from '../_data/routes/deps.ts'
import { githubErrorResponse, githubRepoQuerySchema } from './github-repo.ts'

const TREE_MAX_AGE = 3600
const FILE_MAX_AGE = 3600
const README_MAX_AGE = 600
/** Files over this many bytes are `too_large` (SPEC §6.5.4: "over 1 MB"). */
export const MAX_FILE_BYTES = 1_000_000
/** A NUL byte this early makes a file `binary`. */
const BINARY_SNIFF_BYTES = 8192
/** Git's empty tree, the `sha` of an empty repository's tree. */
export const EMPTY_TREE_SHA = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'
const IMAGE_EXTENSIONS = /\.(png|jpe?g|gif|webp|svg)$/i
// One tree or file can be large (a truncated tree is up to 7 MB of JSON, a text file up to 1 MB), so each cache also
// has a byte budget, measured as JSON or string length; a value over its budget is served but not kept.
const MiB = 1024 * 1024
const TREE_CACHE = { entries: 500, maxBytes: 24 * MiB }
const FILE_CACHE = { entries: 500, maxBytes: 16 * MiB }
const README_CACHE = { entries: 500, maxBytes: 8 * MiB }

/** A branch, tag or commit SHA: git's ref characters, never `..`, `//`, `:` or a leading `-`, `.` or `/`. */
const refSchema = z
  .string()
  .max(255)
  .regex(/^[A-Za-z0-9_][A-Za-z0-9._/-]*$/)
  .refine((ref) => !ref.includes('..') && !ref.includes('//') && !ref.endsWith('/') && !ref.endsWith('.'), 'invalid ref')

/** A path inside the repo: `/`-separated, no empty, `.` or `..` segment, no control characters. */
const repoPathSchema = z
  .string()
  .min(1)
  .max(4096)
  // eslint-disable-next-line no-control-regex
  .refine((path) => !/[\u0000-\u001f\u007f]/.test(path), 'invalid path')
  .refine((path) => path.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..'), 'invalid path')

const treeQuerySchema = githubRepoQuerySchema.extend({ ref: refSchema, path: repoPathSchema.optional() })
const fileQuerySchema = githubRepoQuerySchema.extend({ ref: refSchema, path: repoPathSchema })

const encodePath = (value: string) => value.split('/').map(encodeURIComponent).join('/')
/** GitHub owner and repo names are case-insensitive; refs and paths are not. */
const repoKey = (owner: string, repo: string) => `${owner}/${repo}`.toLowerCase()

export function rawFileUrl(owner: string, repo: string, ref: string, path: string): string {
  return `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodePath(ref)}/${encodePath(path)}`
}

function toRepoTree(ref: string, dir: string | undefined, json: GitHubTreeJson): RepoTree {
  const prefix = dir ? `${dir}/` : ''
  const entries: RepoTree['entries'] = []
  for (const entry of json.tree) {
    // `commit` entries are submodules: there is nothing to show from this repo.
    if (entry.type !== 'blob' && entry.type !== 'tree') continue
    const path = `${prefix}${entry.path}`
    entries.push(entry.type === 'blob' && entry.size !== undefined ? { path, type: 'blob', size: entry.size } : { path, type: entry.type })
  }
  return { ref, sha: json.sha, truncated: json.truncated, entries }
}

function toRepoFile(path: string, rawUrl: string, file: { bytes: Uint8Array; size: number; complete: boolean }): RepoFile {
  const base = { path, size: file.size, rawUrl }
  if (IMAGE_EXTENSIONS.test(path)) return { ...base, kind: 'image' }
  if (!file.complete || file.size > MAX_FILE_BYTES) return { ...base, kind: 'too_large' }
  if (file.bytes.subarray(0, BINARY_SNIFF_BYTES).includes(0)) return { ...base, kind: 'binary' }
  return { ...base, kind: 'text', content: new TextDecoder('utf-8').decode(file.bytes) }
}

/** Answers a GitHub failure; anything else is rethrown for the router's error boundary. */
function failure(error: unknown, notFound?: Response): Response {
  if (!(error instanceof GitHubError)) throw error
  if (error.code === 'not_found' && notFound) return notFound
  return githubErrorResponse(error)
}

const clients = new WeakMap<RouteDeps, GitHubClient>()

/** One GitHub client (and ETag cache) for the code routes of a route set. Opened on the first call: building the routes reads no secret. */
function githubFor(deps: RouteDeps): GitHubClient {
  let client = clients.get(deps)
  if (!client) {
    client = createGitHubClient({ token: deps.githubToken ? deps.githubToken() : serverEnv().githubToken })
    clients.set(deps, client)
  }
  return client
}

export function githubCodeRoutes(deps: RouteDeps): Route[] {
  const trees = createCachedLoader<RepoTree>(TREE_CACHE.entries, TREE_MAX_AGE * 1000, {
    maxBytes: TREE_CACHE.maxBytes,
    sizeOf: (tree) => JSON.stringify(tree).length,
  })
  const files = createCachedLoader<RepoFile>(FILE_CACHE.entries, FILE_MAX_AGE * 1000, {
    maxBytes: FILE_CACHE.maxBytes,
    sizeOf: (file) => (file.content?.length ?? 0) + file.path.length + file.rawUrl.length,
  })
  const readmes = createCachedLoader<Readme>(README_CACHE.entries, README_MAX_AGE * 1000, {
    maxBytes: README_CACHE.maxBytes,
    sizeOf: (readme) => (readme.html?.length ?? 0) + (readme.path?.length ?? 0),
  })

  return [
    {
      method: 'GET',
      path: '/github/tree',
      async handler({ request }) {
        await requireSession(request, deps.auth())
        const { owner, repo, ref, path } = parseQuery(request, treeQuerySchema)
        try {
          const tree = await trees(`${repoKey(owner, repo)}\n${ref}\n${path ?? ''}`, async () => {
            try {
              // `ref:path` names a folder's tree (as `git rev-parse` does); without a path the whole tree, recursively.
              const json = await githubFor(deps).getTree(owner, repo, path ? `${ref}:${path}` : ref, { recursive: !path })
              return toRepoTree(ref, path, json)
            } catch (error) {
              // GitHub answers 409 "Git Repository is empty" for a repo with no commits: that is an empty tree.
              if (error instanceof GitHubError && error.code === 'empty_repo') return { ref, sha: EMPTY_TREE_SHA, truncated: false, entries: [] }
              throw error
            }
          })
          return json(tree, { maxAge: TREE_MAX_AGE })
        } catch (error) {
          return failure(error)
        }
      },
    },
    {
      method: 'GET',
      path: '/github/file',
      async handler({ request }) {
        await requireSession(request, deps.auth())
        const { owner, repo, ref, path } = parseQuery(request, fileQuerySchema)
        try {
          const file = await files(`${repoKey(owner, repo)}\n${ref}\n${path}`, async () => {
            try {
              const raw = await githubFor(deps).getRawFile(owner, repo, ref, path, { maxBytes: MAX_FILE_BYTES })
              return toRepoFile(path, rawFileUrl(owner, repo, ref, path), raw)
            } catch (error) {
              // An empty repository has no files.
              if (error instanceof GitHubError && error.code === 'empty_repo') throw new GitHubError('not_found')
              throw error
            }
          })
          return json(file, { maxAge: FILE_MAX_AGE })
        } catch (error) {
          return failure(error, apiError('not_found', 'File not found', 404))
        }
      },
    },
    {
      method: 'GET',
      path: '/github/readme',
      async handler({ request }) {
        await requireSession(request, deps.auth())
        const { owner, repo } = parseQuery(request, githubRepoQuerySchema)
        try {
          const readme = await readmes(repoKey(owner, repo), async () => {
            let found: { html: string; path: string } | null
            try {
              found = await githubFor(deps).getReadmeHtml(owner, repo)
            } catch (error) {
              if (error instanceof GitHubError && error.code === 'empty_repo') found = null
              else throw error
            }
            if (!found) return { html: null }
            // HEAD is the default branch, the one GitHub rendered the README from.
            return { html: await processReadmeHtml(found.html, { owner, repo, ref: 'HEAD', path: found.path }), path: found.path }
          })
          return json(readme, { maxAge: README_MAX_AGE })
        } catch (error) {
          return failure(error)
        }
      },
    },
  ]
}
