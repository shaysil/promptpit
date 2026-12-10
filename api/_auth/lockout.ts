// Failure counters: the per-email lockout for failed sign-ins (PLAN M2.7 review round, SPEC §6.2, §10.4) and the
// per-IP limit on wrong invite codes, shared by email and social sign-up (PLAN MS.1). Counters live in Better Auth's `rate_limit`
// table under a namespaced key, so they hold across serverless instances. The key is a SHA-256 of the normalized email
// or IP: the raw value is never stored. Only failures count; a success does not touch any counter. The library also
// cleans that table up: a window added here must be part of RETENTION_RULE in auth.ts. Server-only.
import { createHash } from 'node:crypto'
import { eq, sql } from 'drizzle-orm'
import { newId } from '../../shared/domain/ids.ts'
import type { Db, DbOrTx } from '../_db/client.ts'
import { rateLimit } from '../_db/schema.ts'

/** With no trusted IP header every caller shares one bucket (per path here and in auth.ts), which allows this many times the limit. */
export const NO_IP_MULTIPLIER = 10

/** Failed sign-ins allowed per email in one window; the next attempt is refused with 429 before the password is checked. */
export const SIGN_IN_FAILURE_MAX = 5
/** Seconds. The window starts at the first failure and ends WINDOW seconds later (it is not extended by later failures). */
export const SIGN_IN_FAILURE_WINDOW = 15 * 60

export const normalizeEmail = (email: string): string => email.trim().toLowerCase()

const digest = (value: string): string => createHash('sha256').update(value, 'utf8').digest('hex')

export function failureKey(email: string): string {
  return `signin-fail:${digest(normalizeEmail(email))}`
}

/** Seconds until the counter under `key` allows another attempt, or 0. */
async function retryAfter(db: DbOrTx, key: string, max: number, windowSeconds: number, now: number): Promise<number> {
  const [row] = await db.select().from(rateLimit).where(eq(rateLimit.key, key))
  if (!row) return 0
  const windowEnd = Number(row.lastRequest) + windowSeconds * 1000
  if (windowEnd <= now || row.count < max) return 0
  return Math.max(1, Math.ceil((windowEnd - now) / 1000))
}

/** Counts one failure under `key` (atomic upsert; a new window starts when the old one has ended). */
async function recordFailure(db: DbOrTx, key: string, windowSeconds: number, now: number): Promise<void> {
  const cutoff = now - windowSeconds * 1000
  const expired = sql`${rateLimit.lastRequest} <= ${cutoff}`
  await db
    .insert(rateLimit)
    .values({ id: newId(), key, count: 1, lastRequest: now })
    .onConflictDoUpdate({
      target: rateLimit.key,
      set: {
        count: sql`CASE WHEN ${expired} THEN 1 ELSE ${rateLimit.count} + 1 END`,
        lastRequest: sql`CASE WHEN ${expired} THEN ${now} ELSE ${rateLimit.lastRequest} END`,
      },
    })
}

/** Seconds until `email` may try again, or 0 when it is not locked out. */
export function lockoutRetryAfter(db: Db, email: string, now: number = Date.now()): Promise<number> {
  return retryAfter(db, failureKey(email), SIGN_IN_FAILURE_MAX, SIGN_IN_FAILURE_WINDOW, now)
}

/** Counts one failed sign-in for `email`. */
export function recordSignInFailure(db: Db, email: string, now: number = Date.now()): Promise<void> {
  return recordFailure(db, failureKey(email), SIGN_IN_FAILURE_WINDOW, now)
}

/** Wrong invite codes allowed per IP in one window, email and social sign-up together. */
export const INVITE_FAILURE_MAX = 30
/** Seconds. */
export const INVITE_FAILURE_WINDOW = 60 * 60

/** `ip` is a trusted, normalized client address (`trustedIp`), or null: then every such caller shares one bucket. */
const inviteKey = (ip: string | null): string => `invite-fail:${ip === null ? 'no-ip' : digest(ip)}`

/** Seconds until `ip` may try another invite code, or 0 when it is not locked out. */
function inviteRetryAfter(db: DbOrTx, ip: string | null): Promise<number> {
  const max = ip === null ? INVITE_FAILURE_MAX * NO_IP_MULTIPLIER : INVITE_FAILURE_MAX
  return retryAfter(db, inviteKey(ip), max, INVITE_FAILURE_WINDOW, Date.now())
}

/** Counts one wrong invite code from `ip`. */
export function recordInviteFailure(db: DbOrTx, ip: string | null): Promise<void> {
  return recordFailure(db, inviteKey(ip), INVITE_FAILURE_WINDOW, Date.now())
}

export type InviteVerdict = { outcome: 'match' } | { outcome: 'wrong' } | { outcome: 'locked'; retryAfter: number }

/**
 * Compares one invite code within `ip`'s budget of wrong ones. Looking at the budget, comparing and counting a wrong
 * code happen under one lock per address, so requests that arrive together are taken one at a time and no more than the
 * budget are ever compared and found wrong. Over the limit `matches` is not called, and a right code costs nothing. The
 * lock ends with the transaction (safe behind Neon's pooler) and nothing else runs under it.
 */
export function checkInviteCode(db: Db, ip: string | null, matches: () => boolean): Promise<InviteVerdict> {
  return db.transaction(async (tx): Promise<InviteVerdict> => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${inviteKey(ip)}, 0))`)
    const retryAfter = await inviteRetryAfter(tx, ip)
    if (retryAfter > 0) return { outcome: 'locked', retryAfter }
    if (matches()) return { outcome: 'match' }
    await recordInviteFailure(tx, ip)
    return { outcome: 'wrong' }
  })
}
