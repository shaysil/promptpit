// The link preview of a fetched page (SPEC §6.6, §8.4, §8.5). The <head> that safeFetch read is parsed by rehype-parse
// (parse5: a spec-compliant tokenizer, linear time, nothing is run or fetched) and its meta, title and link elements
// are read. Every text is cut first, then stripped of markup, controls and bidi overrides, collapsed, trimmed and cut
// to a length (all with linear patterns); every URL is made absolute against the page's final address, must be http(s)
// and loses any `user:pass@`. Server-only.
import rehypeParse from 'rehype-parse'
import { unified } from 'unified'
import { visit } from 'unist-util-visit'
import { LinkPreviewSchema } from '../../shared/api.ts'
import { LIMITS } from '../../shared/domain/limits.ts'
import { isHttpUrl } from '../../shared/domain/schemas.ts'
import type { LinkPreview } from '../../shared/domain/types.ts'

/** Longest kept text, in code points, and the longest kept URL. */
export const PREVIEW_LIMITS = {
  title: LIMITS.linkTitle,
  description: LIMITS.linkDescription,
  siteName: LIMITS.linkSiteName,
  url: LIMITS.linkUrl,
} as const

/** What the page says about itself: the first non-empty value of each meta key, the title and the icon links. */
interface HeadFacts {
  meta: Map<string, string>
  title?: string
  icons: string[]
  appleIcons: string[]
}

// Structural types for the few hast fields read here (hast's own types are not a direct dependency).
interface TextLike {
  type: string
  value?: unknown
  children?: readonly TextLike[]
}

const textOf = (node: TextLike): string =>
  node.type === 'text' && typeof node.value === 'string' ? node.value : (node.children ?? []).map((child) => textOf(child)).join('')

const stringProp = (element: { properties: Record<string, unknown> }, name: string): string | undefined => {
  const value = element.properties[name]
  return typeof value === 'string' ? value : undefined
}

function readHead(html: string): HeadFacts {
  const facts: HeadFacts = { meta: new Map(), icons: [], appleIcons: [] }
  if (html.trim() === '') return facts
  const tree = unified().use(rehypeParse).parse(html)
  visit(tree, 'element', (element) => {
    if (element.tagName === 'meta') {
      const key = (stringProp(element, 'property') ?? stringProp(element, 'name'))?.trim().toLowerCase()
      const content = stringProp(element, 'content')
      if (key && content?.trim() && !facts.meta.has(key)) facts.meta.set(key, content)
    } else if (element.tagName === 'title') {
      facts.title ??= textOf(element)
    } else if (element.tagName === 'link') {
      const href = stringProp(element, 'href')
      const rel = element.properties.rel
      // hast keeps rel as a list of tokens ("shortcut icon" -> ["shortcut", "icon"]).
      const rels = Array.isArray(rel) ? rel.map((token) => String(token).toLowerCase()) : []
      if (!href?.trim()) return
      if (rels.includes('icon')) facts.icons.push(href)
      else if (rels.includes('apple-touch-icon') || rels.includes('apple-touch-icon-precomposed')) facts.appleIcons.push(href)
    }
  })
  return facts
}

/**
 * Plain text of at most `max` code points: no tags, controls, bidi overrides/isolates (U+202A-202E, U+2066-2069, which
 * could make a title render reversed), BOM, lone surrogates or runs of whitespace; undefined when empty. The raw value
 * is cut to `max * 4` first, so no pattern ever sees more than a few kB.
 */
function cleanText(value: string | undefined, max: number): string | undefined {
  if (value === undefined) return undefined
  const text = value
    .slice(0, max * 4)
    .replace(/<[^<>]*>/g, ' ')
    .replace(/[<>]/g, '')
    .replace(/[‪-‮⁦-⁩﻿]/g, '')
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '')
    // oxlint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (text === '') return undefined
  const points = Array.from(text)
  return points.length <= max ? text : points.slice(0, max).join('').trimEnd()
}

const firstText = (values: (string | undefined)[], max: number): string | undefined => {
  for (const value of values) {
    const text = cleanText(value, max)
    if (text) return text
  }
  return undefined
}

/**
 * `raw` made absolute against `base`, without credentials; undefined unless a valid http(s) URL of <= 2048 chars (https
 * only with `httpsOnly`, for the image and the icon: the app's CSP loads only https images).
 */
function absoluteUrl(raw: string | undefined, base: string, httpsOnly = false): string | undefined {
  const trimmed = raw?.trim()
  if (!trimmed || trimmed.length > PREVIEW_LIMITS.url * 2) return undefined
  let url: URL
  try {
    url = new URL(trimmed, base)
  } catch {
    return undefined
  }
  url.username = ''
  url.password = ''
  const href = url.href
  return href.length <= PREVIEW_LIMITS.url && isHttpUrl(href) && (!httpsOnly || url.protocol === 'https:') ? href : undefined
}

const firstUrl = (values: (string | undefined)[], base: string, httpsOnly = false): string | undefined => {
  for (const value of values) {
    const url = absoluteUrl(value, base, httpsOnly)
    if (url) return url
  }
  return undefined
}

/** The preview with nothing but the address: for a page that is not HTML. Throws for an unusable address. */
export function minimalPreview(url: string): LinkPreview {
  return LinkPreviewSchema.parse({ url: absoluteUrl(url, url), fetchedAt: new Date().toISOString() })
}

/**
 * The LinkPreview of `html`, a page's <head> as fetched from `finalUrl` (after redirects). It reports `url` (by default
 * `finalUrl`; the route passes the address the member pasted), while relative image and icon URLs resolve against
 * `finalUrl`. Title: og:title, twitter:title, <title>. Description: og:description, twitter:description, the meta
 * description. Image: og:image (or its :url / :secure_url), twitter:image. Icon: rel=icon (incl. "shortcut icon"),
 * then apple-touch-icon, else /favicon.ico; a page that names only unusable icons gets none. Only https images and icons are kept. Throws for an unusable
 * `url` or `finalUrl`.
 */
export async function extractPreview(html: string, finalUrl: string, url: string = finalUrl): Promise<LinkPreview> {
  const base = absoluteUrl(finalUrl, finalUrl)
  if (!base) throw new TypeError('Not a valid http(s) address')
  const { meta, title, icons, appleIcons } = readHead(html)
  const declaredIcons = [...icons, ...appleIcons]
  const preview: Partial<LinkPreview> = {
    url: absoluteUrl(url, url),
    title: firstText([meta.get('og:title'), meta.get('twitter:title'), title], PREVIEW_LIMITS.title),
    description: firstText(
      [meta.get('og:description'), meta.get('twitter:description'), meta.get('description')],
      PREVIEW_LIMITS.description,
    ),
    image: firstUrl(
      [meta.get('og:image'), meta.get('og:image:url'), meta.get('og:image:secure_url'), meta.get('twitter:image'), meta.get('twitter:image:src')],
      base,
      true,
    ),
    siteName: cleanText(meta.get('og:site_name'), PREVIEW_LIMITS.siteName),
    favicon: declaredIcons.length > 0 ? firstUrl(declaredIcons, base, true) : absoluteUrl('/favicon.ico', base, true),
    fetchedAt: new Date().toISOString(),
  }
  for (const key of Object.keys(preview) as (keyof LinkPreview)[]) {
    if (preview[key] === undefined) delete preview[key]
  }
  return LinkPreviewSchema.parse(preview)
}
