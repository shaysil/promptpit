// The cohort invite code (SPEC §6.2). Server-only.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto'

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

/** What the OAuth state keeps instead of the code: an HMAC of the normalized code, keyed with the auth secret. */
export function inviteProof(code: string, secret: string): string {
  return createHmac('sha256', secret).update(`invite-proof:${normalize(code)}`, 'utf8').digest('hex')
}

/** True when `proof` was made from the current code `expected`. Closed when there is no code, as above. */
export function inviteProofMatches(proof: unknown, expected: string | undefined, secret: string): boolean {
  if (typeof proof !== 'string' || typeof expected !== 'string' || normalize(expected) === '') return false
  const want = Buffer.from(inviteProof(expected, secret))
  const got = Buffer.from(proof)
  return got.length === want.length && timingSafeEqual(got, want)
}
