// Per-email lockout for failed sign-ins (PLAN M2.7 review round, SPEC §6.2, §10.4). Counters live in Better Auth's
// `rate_limit` table under a namespaced key, so they hold across serverless instances. The key is a SHA-256 of the
// normalized email: the raw address is never stored. Only failures count; a success does not touch any counter.
// Server-only.
import { createHash } from 'node:crypto'
import { eq, sql } from 'drizzle-orm'
import { newId } from '../../shared/domain/ids.ts'
import type { Db } from '../_db/client.ts'
import { rateLimit } from '../_db/schema.ts'

/** Failed sign-ins allowed per email in one window; the next attempt is refused with 429 before the password is checked. */
export const SIGN_IN_FAILURE_MAX = 5
/** Seconds. The window starts at the first failure and ends WINDOW seconds later (it is not extended by later failures). */
export const SIGN_IN_FAILURE_WINDOW = 15 * 60

export const normalizeEmail = (email: string): string => email.trim().toLowerCase()

export function failureKey(email: string): string {
  return `signin-fail:${createHash('sha256').update(normalizeEmail(email), 'utf8').digest('hex')}`
}

/** Seconds until `email` may try again, or 0 when it is not locked out. */
export async function lockoutRetryAfter(db: Db, email: string, now: number = Date.now()): Promise<number> {
  const [row] = await db.select().from(rateLimit).where(eq(rateLimit.key, failureKey(email)))
  if (!row) return 0
  const windowEnd = Number(row.lastRequest) + SIGN_IN_FAILURE_WINDOW * 1000
  if (windowEnd <= now || row.count < SIGN_IN_FAILURE_MAX) return 0
  return Math.max(1, Math.ceil((windowEnd - now) / 1000))
}

/** Counts one failed sign-in for `email` (atomic upsert; a new window starts when the old one has ended). */
export async function recordSignInFailure(db: Db, email: string, now: number = Date.now()): Promise<void> {
  const cutoff = now - SIGN_IN_FAILURE_WINDOW * 1000
  const expired = sql`${rateLimit.lastRequest} <= ${cutoff}`
  await db
    .insert(rateLimit)
    .values({ id: newId(), key: failureKey(email), count: 1, lastRequest: now })
    .onConflictDoUpdate({
      target: rateLimit.key,
      set: {
        count: sql`CASE WHEN ${expired} THEN 1 ELSE ${rateLimit.count} + 1 END`,
        lastRequest: sql`CASE WHEN ${expired} THEN ${now} ELSE ${rateLimit.lastRequest} END`,
      },
    })
}
