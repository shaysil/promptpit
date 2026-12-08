// Feed filters (SPEC §6.3) and the opaque pagination cursor.
import { LIMITS } from '../domain/limits.ts'
import type { FeedFilter, Post, RepoRef } from '../domain/types.ts'

/** A post that carries a GitHub repo (link and prompt posts only). */
export function hasRepo(post: Post): boolean {
  return (post.type === 'link' || post.type === 'prompt') && post.repo !== undefined
}

/** 'prompts' = prompt posts; 'projects' = any post with a repo (a prompt with a repo is both). */
export function matchesFilter(post: Post, filter: FeedFilter): boolean {
  if (filter === 'prompts') return post.type === 'prompt'
  if (filter === 'projects') return hasRepo(post)
  return true
}

export interface LiveTileEntry {
  post: Post
  repo: RepoRef
}

/**
 * The "Live this week" tiles (SPEC §6.3), and the profile's Live apps (no `days`): posts whose repo has a live URL,
 * newest first, one per repo, at most `max`.
 */
export function liveTiles(posts: Post[], now: Date, { days, max }: { days?: number; max: number }): LiveTileEntry[] {
  const since = days === undefined ? -Infinity : now.getTime() - days * 86_400_000
  const seen = new Set<string>()
  const tiles: LiveTileEntry[] = []
  for (const post of [...posts].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))) {
    if (tiles.length >= max) break
    if (post.type !== 'link' && post.type !== 'prompt') continue
    const { repo } = post
    if (!repo?.liveUrl || Date.parse(post.createdAt) < since) continue
    const key = `${repo.owner}/${repo.name}`.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    tiles.push({ post, repo })
  }
  return tiles
}

// ISO 8601 with a time and zone; the fraction may be up to microseconds (Postgres).
const CURSOR_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,6})?(?:Z|[+-](\d{2}):(\d{2}))$/
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]

/**
 * True for a timestamp that exists. Checked with arithmetic, not Date.parse: V8 rolls `2026-02-30` over to March 2,
 * but Postgres rejects it, and a cursor that gets that far would turn a 400 into a 500.
 */
function isRealTimestamp(text: string): boolean {
  const m = CURSOR_TIME.exec(text)
  if (!m) return false
  const [year, month, day, hour, minute, second] = m.slice(1, 7).map(Number)
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  if (year < 1 || month < 1 || month > 12) return false
  if (day < 1 || day > DAYS_IN_MONTH[month - 1] + (month === 2 && leap ? 1 : 0)) return false
  if (hour > 23 || minute > 59 || second > 59) return false
  return m[7] === undefined || (Number(m[7]) <= 23 && Number(m[8]) <= 59)
}
const CURSOR_ID = /^[A-Za-z0-9_.:-]{1,100}$/

/** An opaque cursor for "posts older than this one": base64url of `[createdAt, id]`. */
export function encodeCursor(p: { createdAt: string; id: string }): string {
  const bytes = new TextEncoder().encode(JSON.stringify([p.createdAt, p.id]))
  const binary = Array.from(bytes, (b) => String.fromCharCode(b)).join('')
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
}

/** The inverse of encodeCursor; `null` for anything that is not exactly what it produces. */
export function decodeCursor(c: string): { createdAt: string; id: string } | null {
  if (c.length === 0 || c.length > LIMITS.cursorMax || !/^[A-Za-z0-9_-]+$/.test(c)) return null
  try {
    const b64 = c.replaceAll('-', '+').replaceAll('_', '/')
    const binary = atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, '='))
    const text = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(binary, (ch) => ch.charCodeAt(0)))
    const value: unknown = JSON.parse(text)
    if (!Array.isArray(value) || value.length !== 2) return null
    const [createdAt, id] = value as unknown[]
    if (typeof createdAt !== 'string' || typeof id !== 'string') return null
    if (!isRealTimestamp(createdAt) || !CURSOR_ID.test(id)) return null
    return { createdAt, id }
  } catch {
    return null
  }
}
