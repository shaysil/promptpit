// The link preview of a fetched page (SPEC §6.6, §8.4, §8.5): open-graph-scraper reads the HTML we already fetched with
// safeFetch (it is never given a URL, so it makes no request of its own). It parses with cheerio and runs nothing.
// Every text is decoded, stripped of markup, collapsed, trimmed and cut to a length; every URL is made absolute against
// the page's final address, must be http(s) and loses any `user:pass@`. Server-only.
import ogs from 'open-graph-scraper'
import type { OpenGraphScraperOptions } from 'open-graph-scraper/types'
import type { LinkPreview } from '../../shared/domain/types.ts'
import { isHttpUrl } from '../../shared/domain/schemas.ts'
import { LinkPreviewSchema } from '../../shared/api.ts'

/** Longest kept text, in code points, and the longest kept URL. */
export const PREVIEW_LIMITS = { title: 300, description: 500, siteName: 100, url: 2048 } as const

// og:title and og:description are read raw as custom tags, so the order og -> twitter -> page fallback is ours:
// ogs' own ogTitle/ogDescription fall back to <title> and the meta description before twitter:* is considered.
// No image fallback: ogs would otherwise scan <img> elements, which are not a preview the page chose.
const OGS_OPTIONS: Omit<OpenGraphScraperOptions, 'html' | 'url'> = {
  onlyGetOpenGraphInfo: ['image', 'audioUrl', 'date', 'locale', 'logo', 'url'],
  customMetaTags: [
    { multiple: false, property: 'og:title', fieldName: 'title' },
    { multiple: false, property: 'og:description', fieldName: 'description' },
  ],
}

type OgsResult = {
  customMetaTags?: Record<string, unknown>
  ogTitle?: string
  ogDescription?: string
  twitterTitle?: string
  twitterDescription?: string
  ogSiteName?: string
  ogImage?: { url?: string }[]
  twitterImage?: { url?: string }[]
  favicon?: string
}

async function scrape(html: string): Promise<OgsResult> {
  if (html.trim() === '') return {}
  try {
    const { result } = await ogs({ ...OGS_OPTIONS, html })
    return result as OgsResult
  } catch {
    return {}
  }
}

/**
 * Plain text of at most `max` code points: no tags, controls, bidi overrides/isolates (U+202A-202E, U+2066-2069, which
 * could make a title render reversed), BOM or runs of whitespace; undefined when empty.
 */
function cleanText(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined
  const text = value
    .replace(/<[^>]*>/g, ' ')
    .replace(/[<>]/g, '')
    .replace(/[‪-‮⁦-⁩﻿]/g, '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (text === '') return undefined
  const points = Array.from(text)
  return points.length <= max ? text : points.slice(0, max).join('').trimEnd()
}

/** `raw` made absolute against `base`, without credentials; undefined unless a valid http(s) URL. */
function absoluteUrl(raw: unknown, base: string): string | undefined {
  if (typeof raw !== 'string' || raw.trim() === '') return undefined
  let url: URL
  try {
    url = new URL(raw.trim(), base)
  } catch {
    return undefined
  }
  url.username = ''
  url.password = ''
  const href = url.href
  return href.length <= PREVIEW_LIMITS.url && isHttpUrl(href) ? href : undefined
}

const firstUrl = (images: { url?: string }[] | undefined): string | undefined => images?.find((image) => image.url)?.url

/** The preview with nothing but the address: for a page that is not HTML, or has nothing to show. */
export function minimalPreview(url: string): LinkPreview {
  const clean = absoluteUrl(url, url)
  if (!clean) throw new TypeError('Not a valid http(s) address')
  return { url: clean, fetchedAt: new Date().toISOString() }
}

/** The LinkPreview of `html`, a page's <head> as fetched from `finalUrl` (after redirects). */
export async function extractPreview(html: string, finalUrl: string): Promise<LinkPreview> {
  const base = minimalPreview(finalUrl)
  const og = await scrape(html)
  const custom = og.customMetaTags ?? {}
  const preview: LinkPreview = {
    url: base.url,
    title:
      cleanText(custom.title, PREVIEW_LIMITS.title) ??
      cleanText(og.twitterTitle, PREVIEW_LIMITS.title) ??
      cleanText(og.ogTitle, PREVIEW_LIMITS.title),
    description:
      cleanText(custom.description, PREVIEW_LIMITS.description) ??
      cleanText(og.twitterDescription, PREVIEW_LIMITS.description) ??
      cleanText(og.ogDescription, PREVIEW_LIMITS.description),
    image: absoluteUrl(firstUrl(og.ogImage), base.url) ?? absoluteUrl(firstUrl(og.twitterImage), base.url),
    siteName: cleanText(og.ogSiteName, PREVIEW_LIMITS.siteName),
    // A page that names an unusable icon gets none, rather than a guess.
    favicon: og.favicon ? absoluteUrl(og.favicon, base.url) : absoluteUrl('/favicon.ico', base.url),
    fetchedAt: base.fetchedAt,
  }
  for (const key of Object.keys(preview) as (keyof LinkPreview)[]) {
    if (preview[key] === undefined) delete preview[key]
  }
  return LinkPreviewSchema.parse(preview)
}
