// The cohort invite code (SPEC §6.2). Server-only.
import { createHash, timingSafeEqual } from 'node:crypto'

const normalize = (value: string): string => value.trim().toLowerCase()
const digest = (value: string): Buffer => createHash('sha256').update(value, 'utf8').digest()

/**
 * True when `given` is a string that equals `expected` after trimming and lowercasing both. An unset or empty
 * `expected` (sign-up closed) never matches, and neither does an empty `given`. The comparison is constant-time: both
 * sides are hashed to the same length first, so neither the content nor the length of the code leaks through timing.
 */
export function inviteCodeMatches(given: unknown, expected: string | undefined): boolean {
  if (typeof given !== 'string' || typeof expected !== 'string') return false
  const want = normalize(expected)
  const got = normalize(given)
  if (want === '' || got === '') return false
  return timingSafeEqual(digest(got), digest(want))
}
