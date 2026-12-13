// Avatars (IM-spec §2): the uploaded photo, else the GitHub avatar when a username is set, else initials.
import { GITHUB_LOGIN } from '../domain/limits.ts'
import type { User } from '../domain/types.ts'

/** What a media id may look like in a path: a ULID or a seed id, never a separator or a dot. */
const SAFE_MEDIA_ID = /^[A-Za-z0-9_-]{1,128}$/

/**
 * Where an avatar comes from: the uploaded photo (`/api/data/media/<id>`, a 302 to the stored image; the id changes with the
 * photo, so a cache never shows an old face), else the GitHub avatar URL, else `undefined` (show initials) when the username is
 * unset, '' or not a valid login.
 */
export function avatarSrc(user: Pick<User, 'githubUsername' | 'avatarMediaId'>): string | undefined {
  if (user.avatarMediaId && SAFE_MEDIA_ID.test(user.avatarMediaId)) return `/api/data/media/${user.avatarMediaId}`
  const login = user.githubUsername
  if (!login || !GITHUB_LOGIN.test(login)) return undefined
  return `https://github.com/${login}.png?size=192`
}

/**
 * The image to try first and the one to try if it fails to load (`<Avatar {...avatarSources(user)} />`): the uploaded photo, then the
 * GitHub avatar, then (no source left) initials. Only keys that have a value are set.
 */
export function avatarSources(user: Pick<User, 'githubUsername' | 'avatarMediaId'>): { src?: string; fallbackSrc?: string } {
  const src = avatarSrc(user)
  const github = avatarSrc({ githubUsername: user.githubUsername })
  return { ...(src !== undefined ? { src } : {}), ...(github !== undefined && github !== src ? { fallbackSrc: github } : {}) }
}

/** The four avatar and repo-cover tints (SPEC §7.1: `--tint-butter|sky|mint|blush`). */
export const TINTS = ['butter', 'sky', 'mint', 'blush'] as const
export type Tint = (typeof TINTS)[number]

/**
 * The tint for a person (handle) or a repo (name): the same key is always the same colour, on every device and on the
 * server (SPEC §7.1). Hash: 32-bit FNV-1a over the trimmed, lowercased UTF-16 code units, then a partial murmur3
 * finalizer (its first xor-shift-multiply step; plain `fnv % 4` clusters on short, similar handles, and this spreads the
 * low bits), modulo 4. Across the 16 seed handles it gives 4 / 5 / 5 / 2. Changing it recolours everyone, so treat it as part of the data format.
 */
export function tintFor(key: string): Tint {
  const text = key.trim().toLowerCase()
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  h ^= h >>> 16
  h = Math.imul(h, 0x85ebca6b) >>> 0
  h ^= h >>> 13
  return TINTS[(h >>> 0) % TINTS.length] as Tint
}
