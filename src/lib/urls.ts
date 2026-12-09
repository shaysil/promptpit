// URL rules for rendering posts (SPEC §6.4.1, §6.4.3). Pure; the schemas validate what is stored, and the checks of
// what is an address and which host a video may have are the schemas' own (shared/domain/schemas.ts).
import { isHttpUrl as isValidUrl, isVideoHost } from '@shared/domain/schemas.ts'

export interface VideoRef {
  source: 'youtube' | 'vimeo'
  id: string
  /** The key of an unlisted Vimeo video. */
  hash?: string
}

function parse(value: string): URL | null {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null
  } catch {
    return null
  }
}

/** True for an address the schemas accept, with no spaces either (the composer's Link and live-site fields). */
export function isHttpUrl(value: string): boolean {
  const text = value.trim()
  return isValidUrl(text) && !/\s/.test(text)
}

/** GitHub's own top-level pages: `github.com/<these>/x` is not a repository. */
const NOT_OWNERS = new Set([
  'about', 'apps', 'codespaces', 'collections', 'contact', 'customer-stories', 'enterprise', 'events', 'explore',
  'features', 'issues', 'login', 'marketplace', 'new', 'notifications', 'orgs', 'pricing', 'pull', 'pulls', 'search',
  'security', 'settings', 'site', 'sponsors', 'team', 'topics', 'trending',
])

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

export function hostOf(url: string): string {
  return parse(url)?.host.replace(/^www\./, '') ?? url
}

export function parseVideoUrl(value: string): VideoRef | null {
  const url = parse(value)
  if (!url) return null
  const parts = url.pathname.split('/').filter(Boolean)
  if (isVideoHost('youtube', value)) {
    const id =
      url.hostname === 'youtu.be'
        ? parts[0]
        : parts[0] === 'watch'
          ? url.searchParams.get('v')
          : ['shorts', 'live', 'embed'].includes(parts[0] ?? '')
            ? parts[1]
            : undefined
    return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? { source: 'youtube', id } : null
  }
  if (isVideoHost('vimeo', value)) {
    const [id, next] = parts[0] === 'video' ? parts.slice(1) : parts
    if (!id || !/^\d+$/.test(id)) return null
    const hash = next ?? url.searchParams.get('h') ?? undefined
    return { source: 'vimeo', id, ...(hash && /^[A-Za-z0-9]+$/.test(hash) ? { hash } : {}) }
  }
  return null
}

export const youtubeEmbedUrl = (id: string): string => `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}`

export const vimeoEmbedUrl = (id: string, hash?: string): string =>
  `https://player.vimeo.com/video/${encodeURIComponent(id)}?dnt=1${hash ? `&h=${encodeURIComponent(hash)}` : ''}`

export interface TextPart {
  type: 'text' | 'link'
  value: string
}

const URL_PATTERN = /https?:\/\/[^\s<>"'⁦-⁩]+/g
const count = (text: string, char: string) => text.split(char).length - 1

/** Punctuation that ends a sentence is not part of the link; a bracket the URL itself opened is. */
function trimLink(link: string): string {
  let end = link.length
  while (end > 0) {
    const last = link[end - 1]!
    const head = link.slice(0, end)
    const unopened = (last === ')' && count(head, ')') > count(head, '(')) || (last === ']' && count(head, ']') > count(head, '['))
    if (!unopened && !'.,;:!?'.includes(last)) break
    end -= 1
  }
  return link.slice(0, end)
}

/** Splits plain text into text and http(s) link parts. */
export function linkify(text: string): TextPart[] {
  const parts: TextPart[] = []
  let done = 0
  for (const match of text.matchAll(URL_PATTERN)) {
    const link = trimLink(match[0])
    if (!parse(link)) continue
    if (match.index > done) parts.push({ type: 'text', value: text.slice(done, match.index) })
    parts.push({ type: 'link', value: link })
    done = match.index + link.length
  }
  if (done < text.length) parts.push({ type: 'text', value: text.slice(done) })
  return parts
}
