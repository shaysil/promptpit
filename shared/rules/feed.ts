// Feed filters (SPEC §6.3) and the opaque pagination cursor.
import type { FeedFilter, Post } from '../domain/types.ts'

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

const MAX_CURSOR_LENGTH = 300
// ISO 8601 with a time and zone; the fraction may be up to microseconds (Postgres).
const CURSOR_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/
const CURSOR_ID = /^[A-Za-z0-9_.:-]{1,100}$/

/** An opaque cursor for "posts older than this one": base64url of `[createdAt, id]`. */
export function encodeCursor(p: { createdAt: string; id: string }): string {
  const bytes = new TextEncoder().encode(JSON.stringify([p.createdAt, p.id]))
  const binary = Array.from(bytes, (b) => String.fromCharCode(b)).join('')
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
}

/** The inverse of encodeCursor; `null` for anything that is not exactly what it produces. */
export function decodeCursor(c: string): { createdAt: string; id: string } | null {
  if (c.length === 0 || c.length > MAX_CURSOR_LENGTH || !/^[A-Za-z0-9_-]+$/.test(c)) return null
  try {
    const b64 = c.replaceAll('-', '+').replaceAll('_', '/')
    const binary = atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, '='))
    const text = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(binary, (ch) => ch.charCodeAt(0)))
    const value: unknown = JSON.parse(text)
    if (!Array.isArray(value) || value.length !== 2) return null
    const [createdAt, id] = value as unknown[]
    if (typeof createdAt !== 'string' || typeof id !== 'string') return null
    if (!CURSOR_TIME.test(createdAt) || Number.isNaN(Date.parse(createdAt)) || !CURSOR_ID.test(id)) return null
    return { createdAt, id }
  } catch {
    return null
  }
}
