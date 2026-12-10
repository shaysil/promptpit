// Failure counters: the per-email lockout for failed sign-ins (PLAN M2.7 review round, SPEC §6.2, §10.4) and the
// per-IP limit on wrong invite codes, shared by email and social sign-up (PLAN MS.1). Counters live in Better Auth's `rate_limit`
// table under a namespaced key, so they hold across serverless instances. The key is a SHA-256 of the normalized email
// or IP: the raw value is never stored. Only failures count; a success does not touch any counter. Counting is exact
// under requests that arrive together: each look at a budget and each change to it happen under that budget's lock
// (`locked`). The library also cleans that table up: a window added here must be part of RETENTION_RULE in auth.ts.
// Server-only.
import { createHash } from 'node:crypto'
import { and, eq, like, lte, sql } from 'drizzle-orm'
import { newId } from '../../shared/domain/ids.ts'
import type { Db, DbOrTx, Tx } from '../_db/client.ts'
import { rateLimit } from '../_db/schema.ts'

/** With no trusted IP header every caller shares one bucket (per path here and in auth.ts), which allows this many times the limit. */
export const NO_IP_MULTIPLIER = 10

/** Failed sign-ins allowed per email in one window; the next attempt is refused with 429 before the password is checked. */
export const SIGN_IN_FAILURE_MAX = 5
/** Seconds. The window starts at the first failure and ends WINDOW seconds later (it is not extended by later failures). */
export const SIGN_IN_FAILURE_WINDOW = 15 * 60
/** Seconds after which a try that was never ended (a killed function) stops counting. */
const SIGN_IN_TRY_LEASE = 30
/** How long a sign-in waits for one of the open tries of its email to end before it is refused. */
const SIGN_IN_WAIT_MS = 10_000

export const normalizeEmail = (email: string): string => email.trim().toLowerCase()

const digest = (value: string): string => createHash('sha256').update(value, 'utf8').digest('hex')

export function failureKey(email: string): string {
  return `signin-fail:${digest(normalizeEmail(email))}`
}

/** The count under `key` in the window running now, and the seconds until that window ends (both 0 with none). */
async function running(db: DbOrTx, key: string, windowSeconds: number, now: number): Promise<{ count: number; endsIn: number }> {
  const [row] = await db.select().from(rateLimit).where(eq(rateLimit.key, key))
  const windowEnd = row ? Number(row.lastRequest) + windowSeconds * 1000 : 0
  if (!row || windowEnd <= now) return { count: 0, endsIn: 0 }
  return { count: row.count, endsIn: Math.max(1, Math.ceil((windowEnd - now) / 1000)) }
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

/**
 * A short transaction that holds the lock of `key`, so that the budget under it is read and changed by one request at a
 * time. Whoever waits gives up after 3 s, so a stalled holder cannot pile up connections. Both settings and lock end
 * with the transaction (safe behind Neon's pooler). Nothing slow may run in `run`, and nothing that needs a second
 * connection.
 */
function locked<T>(db: Db, key: string, run: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SET LOCAL lock_timeout = '3s'`)
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`)
    return run(tx)
  })
}

/** One password check in progress. */
export interface SignInAttempt {
  /** Ends it. `failed`: the password was refused, which counts against the email; anything else costs nothing. */
  settle(failed: boolean): Promise<void>
}

/** A try under way is a row of its own, so that one that is never ended lapses by itself. */
const tryPrefix = (email: string): string => `signin-try:${digest(normalizeEmail(email))}:`

/** One look at the budget of `email`: a try is taken, or it is locked out, or all that is left is being tried. */
function takeTry(db: Db, email: string): Promise<SignInAttempt | { retryAfter: number } | 'busy'> {
  const key = failureKey(email)
  return locked(db, key, async (tx) => {
    const now = Date.now()
    const { count: failed, endsIn } = await running(tx, key, SIGN_IN_FAILURE_WINDOW, now)
    if (failed >= SIGN_IN_FAILURE_MAX) return { retryAfter: endsIn }
    const mine = like(rateLimit.key, `${tryPrefix(email)}%`)
    await tx.delete(rateLimit).where(and(mine, lte(rateLimit.lastRequest, now - SIGN_IN_TRY_LEASE * 1000)))
    if (failed + (await tx.$count(rateLimit, mine)) >= SIGN_IN_FAILURE_MAX) return 'busy'
    const id = newId()
    await tx.insert(rateLimit).values({ id, key: tryPrefix(email) + id, count: 1, lastRequest: now })
    return {
      settle: (failure: boolean) =>
        locked(db, key, async (end) => {
          await end.delete(rateLimit).where(eq(rateLimit.id, id))
          if (failure) await recordFailure(end, key, SIGN_IN_FAILURE_WINDOW, Date.now())
        }),
    }
  })
}

/**
 * Asks to check one password for `email`, before it is compared; the answer is a try to `settle` afterwards, or how
 * long to stay away. Failures and tries under way together never exceed SIGN_IN_FAILURE_MAX, so no more than that many
 * wrong passwords are ever compared in one window, however many arrive at once. When only tries under way stand in the
 * way (one person signing in on several devices), it waits for one to end. No transaction or connection is held while
 * waiting, or while the password is compared.
 */
export async function claimSignInAttempt(
  db: Db,
  email: string,
  opts: { waitMs?: number } = {},
): Promise<SignInAttempt | { retryAfter: number }> {
  const deadline = Date.now() + (opts.waitMs ?? SIGN_IN_WAIT_MS)
  for (let pause = 25; ; pause = Math.min(pause * 2, 400)) {
    const taken = await takeTry(db, email)
    if (taken !== 'busy') return taken
    if (Date.now() >= deadline) return { retryAfter: 1 }
    await new Promise((resolve) => setTimeout(resolve, pause))
  }
}

/** Wrong invite codes allowed per IP in one window, email and social sign-up together. */
export const INVITE_FAILURE_MAX = 30
/** Seconds. */
export const INVITE_FAILURE_WINDOW = 60 * 60

/** `ip` is a trusted, normalized client address (`trustedIp`), or null: then every such caller shares one bucket. */
const inviteKey = (ip: string | null): string => `invite-fail:${ip === null ? 'no-ip' : digest(ip)}`

/** Seconds until `ip` may try another invite code, or 0 when it is not locked out. */
async function inviteRetryAfter(db: DbOrTx, ip: string | null): Promise<number> {
  const max = ip === null ? INVITE_FAILURE_MAX * NO_IP_MULTIPLIER : INVITE_FAILURE_MAX
  const { count, endsIn } = await running(db, inviteKey(ip), INVITE_FAILURE_WINDOW, Date.now())
  return count < max ? 0 : endsIn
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
 * comparison is instant, so unlike a password it can be made under the lock.
 */
export function checkInviteCode(db: Db, ip: string | null, matches: () => boolean): Promise<InviteVerdict> {
  return locked(db, inviteKey(ip), async (tx): Promise<InviteVerdict> => {
    const retryAfter = await inviteRetryAfter(tx, ip)
    if (retryAfter > 0) return { outcome: 'locked', retryAfter }
    if (matches()) return { outcome: 'match' }
    await recordInviteFailure(tx, ip)
    return { outcome: 'wrong' }
  })
}
