// Pure rules of the code market (MK-spec §2, §4, §5): which posts can be listed, tags, ratings, search text.
// No database and no UI here; the server and the client both read these.
import type { Post, RepoRef } from '../domain/types.ts'
import { MENTION_TOKEN_RE, searchKey } from './mentions.ts'

/** The listing categories, in the order the chips and the form show them. */
export const LISTING_CATEGORIES = [
  'prompts',
  'prompt_packs',
  'agent_skills',
  'claude_md',
  'code_snippets',
  'ui_components',
  'templates',
  'scripts_tools',
] as const

export type ListingCategory = (typeof LISTING_CATEGORIES)[number]

export const MARKET = {
  titleMax: 80,
  tagsMax: 5,
  tagMax: 24,
  notesMax: 2000,
  reviewMax: 1000,
  codeMax: 20000,
  languageMax: 30,
  /** Fewer ratings than this show "New" and the count, not an average. */
  ratingsForAverage: 3,
  /** Bayesian prior for "Top rated": a listing starts at 3.5 with the weight of 3 ratings. A change also needs a migration of `listings.bayes_score`; the MK.4 equality test guards it. */
  bayesPrior: 3.5,
  bayesWeight: 3,
  popularDays: 30,
  popularMax: 3,
  pageSize: 10,
  ratingsPageSize: 20,
  tagSuggestMax: 8,
  qMax: 100,
  searchDebounceMs: 300,
  previewLines: 3,
  previewMax: 300,
  /**
   * MK.1 (local Postgres 18, `en_US.utf8`, libc): `pg_trgm` extracts trigrams from Hebrew letters, so the search ORs in
   * `word_similarity(q, title_key) >= 0.4`. ILIKE over `title_key` / `search_text` is always the matcher. Set to false
   * if the same check fails on Neon at the first deploy that includes the market.
   */
  fuzzy: true,
} as const

/** Per-person limits for the writes of the market. `windowMin` is in minutes. */
export const RATE_MARKET = {
  listings: { max: 10, windowMin: 10 },
  ratings: { max: 30, windowMin: 10 },
  uses: { max: 60, windowMin: 1 },
} as const

/** What the rules need to know of a post. Structural, so it accepts a `Post` of any type. */
export interface PostShape {
  type: string
  repo?: RepoRef
}

/** A post that can be a listing: a prompt or code post, or a link post with a GitHub repo. A real `Post`, narrowed. */
export type ListablePost =
  | Extract<Post, { type: 'prompt' | 'code' }>
  | (Extract<Post, { type: 'link' }> & { repo: RepoRef })

export function isListable<P extends PostShape>(post: P): post is P & ListablePost {
  if (post.type === 'prompt' || post.type === 'code') return true
  return post.type === 'link' && post.repo !== undefined
}

export type PrimaryAction = 'copy_prompt' | 'copy_code' | 'use_template' | 'open_github'

/** The one primary action of a listing: copy for prompts and code, else Use this template or Open on GitHub. */
export function primaryActionFor(post: { type: ListablePost['type']; repo?: RepoRef }, isTemplate: boolean): PrimaryAction {
  if (post.type === 'prompt') return 'copy_prompt'
  if (post.type === 'code') return 'copy_code'
  return isTemplate ? 'use_template' : 'open_github'
}

/** The repo whose `is_template` flag the server checks: a link or prompt post's repo. Code posts have none. */
export function templateRepoOf(post: PostShape): RepoRef | null {
  if (post.type !== 'link' && post.type !== 'prompt') return null
  return post.repo ?? null
}

/** The Templates category is offered only for a template repo. */
export function canTemplateCategory(isTemplate: boolean | undefined): boolean {
  return isTemplate === true
}

const TAG_RE = /^[a-z0-9א-ת]+(-[a-z0-9א-ת]+)*$/

/**
 * One tag as stored: trimmed, no combining marks (niqqud, accents) or invisible format marks (bidi marks), lower case, runs of spaces become one `-`.
 * Null when it is empty, longer than `MARKET.tagMax`, or has anything but Hebrew or Latin letters, digits and inner `-`.
 */
export function normalizeTag(raw: string): string | null {
  const tag = raw
    .trim()
    .normalize('NFD')
    .replace(/[\p{Mn}\p{Cf}]/gu, '')
    .toLocaleLowerCase('en')
    .replace(/\s+/g, '-')
  if (tag.length === 0 || tag.length > MARKET.tagMax || !TAG_RE.test(tag)) return null
  return tag
}

/**
 * Normalises a list: duplicates (after normalising) are dropped, first one wins. `invalid` holds the entries as typed
 * that are not tags. Blank entries are skipped and not reported. The caller checks `tags.length` against `tagsMax`.
 */
export function normalizeTags(raw: readonly string[]): { tags: string[]; invalid: string[] } {
  const tags: string[] = []
  const invalid: string[] = []
  for (const entry of raw) {
    if (entry.trim() === '') continue
    const tag = normalizeTag(entry)
    if (tag === null) invalid.push(entry)
    else if (!tags.includes(tag)) tags.push(tag)
  }
  return { tags, invalid }
}

/**
 * The text a listing is searched in (`listings.search_text`): title, tags, notes, caption, prompt or code, joined by
 * newlines, lower case and without niqqud (`searchKey`). Mention tokens are removed so a person's id never matches.
 */
export function marketSearchText(parts: {
  title: string
  tags: readonly string[]
  notes?: string
  caption?: string
  prompt?: string
  code?: string
}): string {
  const noTokens = (s: string | undefined) => (s ?? '').replace(MENTION_TOKEN_RE, ' ')
  return searchKey(
    [parts.title, parts.tags.join(' '), noTokens(parts.notes), noTokens(parts.caption), parts.prompt ?? '', parts.code ?? '']
      .filter((part) => part !== '')
      .join('\n'),
  )
}

/** Escapes `\`, `%` and `_` so a search term is literal in `ILIKE ... ESCAPE '\'`. */
export function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`)
}

/** Bayesian average for "Top rated": `(sum + prior * weight) / (count + weight)`. Matches the `bayes_score` column. */
export function bayesScore(count: number, sum: number): number {
  return (sum + MARKET.bayesPrior * MARKET.bayesWeight) / (count + MARKET.bayesWeight)
}

export type RatingDisplay = { kind: 'new'; count: number } | { kind: 'average'; average: number; count: number }

/** "New" with the count under 3 ratings, else the average to one decimal (a half rounds up). */
export function ratingDisplay(count: number, sum: number): RatingDisplay {
  if (count < MARKET.ratingsForAverage) return { kind: 'new', count }
  return { kind: 'average', average: Math.round((sum * 10) / count) / 10, count }
}

/**
 * The card preview of a prompt or code: the first `previewLines` lines after leading blank ones (CRLF read as a line
 * break, indentation kept), cut to `previewMax` code points.
 */
export function previewOf(text: string): string {
  const lines = text.split(/\r\n|\r|\n/)
  const first = lines.findIndex((line) => line.trim() !== '')
  if (first === -1) return ''
  const preview = lines.slice(first, first + MARKET.previewLines).join('\n')
  return Array.from(preview).slice(0, MARKET.previewMax).join('')
}
