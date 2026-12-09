// Which GitHub repository an address names (SPEC §6.4.1, §6.5.1). Pure: the composer reads it while typing, and the
// server when an edit changes a link post's address.
import type { RepoRef } from '../domain/types.ts'

/** GitHub's own top-level pages: `github.com/<these>/x` is not a repository. */
const NOT_OWNERS = new Set([
  'about', 'apps', 'codespaces', 'collections', 'contact', 'customer-stories', 'enterprise', 'events', 'explore',
  'features', 'issues', 'login', 'marketplace', 'new', 'notifications', 'orgs', 'pricing', 'pull', 'pulls', 'search',
  'security', 'settings', 'site', 'sponsors', 'team', 'topics', 'trending',
])

function parse(value: string): URL | null {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null
  } catch {
    return null
  }
}

/**
 * The owner and repository of a github.com address, whatever follows them (`/tree/main`, `.git`, a query or a hash).
 * Null for a profile, an issue or pull request page on its own, a gist and any other host.
 */
export function parseGitHubRepoUrl(value: string): { owner: string; repo: string } | null {
  const text = value.trim()
  const url = parse(text)
  if (!url || /\s/.test(text)) return null
  if (url.hostname !== 'github.com' && url.hostname !== 'www.github.com') return null
  const [owner, rawRepo] = url.pathname.split('/').filter(Boolean)
  const repo = rawRepo?.replace(/\.git$/, '')
  if (!owner || !repo || NOT_OWNERS.has(owner.toLowerCase())) return null
  if (!/^[A-Za-z0-9-]{1,39}$/.test(owner) || !/^(?!\.\.?$)[A-Za-z0-9._-]{1,100}$/.test(repo)) return null
  return { owner, repo }
}

/** `https://github.com/<owner>/<name>` for any GitHub address that names a repository, else null. */
export function repoRefFromUrl(value: string): RepoRef | null {
  const parsed = parseGitHubRepoUrl(value)
  return parsed ? { owner: parsed.owner, name: parsed.repo, url: `https://github.com/${parsed.owner}/${parsed.repo}` } : null
}
