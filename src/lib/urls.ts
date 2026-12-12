// URL rules for rendering posts (SPEC §6.4.1, §6.4.3). Pure; the schemas validate what is stored, and the checks of
// what is an address and which host a video may have are the schemas' own (shared/domain/schemas.ts).
import { isHttpUrl as isValidUrl } from '@shared/domain/schemas.ts'

export { parseGitHubRepoUrl } from '@shared/rules/github.ts'
export { parseVideoUrl, type VideoRef } from '@shared/rules/video.ts'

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

export function hostOf(url: string): string {
  return parse(url)?.host.replace(/^www\./, '') ?? url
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
