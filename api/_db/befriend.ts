// Gives a real account friends among the seed people, so the chat can be tried (owner request 2026-12-16; `npm run db:befriend`,
// scripts/db-befriend.mjs). Same rows as the welcome package (`seed/welcome.ts`): `friendships` stored in `pairOf` order and flagged
// `is_seed`, so `db:unseed` removes them. A pending request between the pair is deleted (its alert goes with it, the foreign key
// cascades); no alert is created. Idempotent: `count` is the number of seed friends the account has after the run, so a second
// run with the same count adds nothing. One transaction per person, each locking the pair's profile rows in `pairOf` order like the
// friends repo (`repos/friends.ts`), so a request answered at the same moment cannot cross it.
//
// The running server's hub keeps each person's friend list in memory until the next friendship event, so presence for the new friends
// shows after the server restarts; the friend list and the chats themselves read the database.
import { and, asc, eq, inArray, ne, or, sql } from 'drizzle-orm'
import { pairOf } from '../../shared/rules/friends.ts'
import type { Db } from './client.ts'
import { friendRequests, friendships, profiles, user } from './schema.ts'
import { SEED_EMAIL_DOMAIN } from './seed/users.ts'

/** A refusal with a message for the owner. */
export class BefriendError extends Error {}

export const DEFAULT_BEFRIEND_COUNT = 5

export interface BefriendResult {
  /** Display names of the seed people made friends in this run, in order. */
  added: string[]
  /** Display names of the seed people the account was already friends with, among the first `count` it should have. */
  already: string[]
  /** Pending requests deleted. */
  cleared: number
  /** How many seed people can be friends (the seed people who exist and are not blocked). */
  available: number
  /** The count asked for, cut to `available`. */
  target: number
}

/** The real account with this address, or a `BefriendError` saying why it cannot be used. */
async function findRealAccount(db: Db, email: string): Promise<string> {
  const normalized = email.trim().toLowerCase()
  const [found] = await db
    .select({ id: user.id, email: user.email, profileId: profiles.userId, isSeed: profiles.isSeed })
    .from(user)
    .leftJoin(profiles, eq(profiles.userId, user.id))
    .where(sql`lower(${user.email}) = ${normalized}`)
  if (!found) throw new BefriendError('No account has that email address. Check it, and sign in once so the account exists.')
  if (found.isSeed === true || found.email.toLowerCase().endsWith(`@${SEED_EMAIL_DOMAIN}`)) {
    throw new BefriendError('That address belongs to a seed person. Give the email address of a real account.')
  }
  if (found.profileId === null) throw new BefriendError('That account has no profile yet. Sign in and finish onboarding first.')
  return found.id
}

/**
 * Makes `email`'s account friends with seed people until it has `count` of them (the first in id order that it is not yet friends
 * with). Throws `BefriendError` for an unknown or seed address, an account with no profile, and a database with no seed people.
 */
export async function befriend(db: Db, input: { email: string; count?: number; now?: Date }): Promise<BefriendResult> {
  const me = await findRealAccount(db, input.email)
  const wanted = input.count ?? DEFAULT_BEFRIEND_COUNT
  const at = input.now ?? new Date()

  const seeds = await db
    .select({ id: profiles.userId, name: user.name })
    .from(profiles)
    .innerJoin(user, eq(user.id, profiles.userId))
    .where(and(eq(profiles.isSeed, true), ne(profiles.userId, me), sql`${user.banned} is not true`))
    .orderBy(asc(profiles.userId))
  if (seeds.length === 0) throw new BefriendError('There are no seed people in this database. Run npm run db:seed first (add --remote for production).')

  const ids = seeds.map((s) => s.id)
  const friends = await db
    .select({ a: friendships.userA, b: friendships.userB })
    .from(friendships)
    .where(or(and(eq(friendships.userA, me), inArray(friendships.userB, ids)), and(eq(friendships.userB, me), inArray(friendships.userA, ids))))
  const friendIds = new Set(friends.map((f) => (f.a === me ? f.b : f.a)))

  const target = Math.min(wanted, seeds.length)
  const already = seeds.filter((s) => friendIds.has(s.id))
  const missing = seeds.filter((s) => !friendIds.has(s.id)).slice(0, Math.max(0, target - already.length))

  const added: string[] = []
  let cleared = 0
  for (const person of missing) {
    const done = await db.transaction(async (tx) => {
      const pair = pairOf(me, person.id)
      for (const id of [pair.userA, pair.userB]) await tx.select({ id: profiles.userId }).from(profiles).where(eq(profiles.userId, id)).for('no key update')
      const gone = await tx
        .delete(friendRequests)
        .where(
          and(
            eq(friendRequests.status, 'pending'),
            or(and(eq(friendRequests.fromId, me), eq(friendRequests.toId, person.id)), and(eq(friendRequests.fromId, person.id), eq(friendRequests.toId, me))),
          ),
        )
        .returning({ id: friendRequests.id })
      const inserted = await tx
        .insert(friendships)
        .values({ ...pair, since: at, isSeed: true })
        .onConflictDoNothing({ target: [friendships.userA, friendships.userB] })
        .returning({ a: friendships.userA })
      return { cleared: gone.length, inserted: inserted.length > 0 }
    })
    cleared += done.cleared
    if (done.inserted) added.push(person.name)
    else already.push(person) // a friendship made between the read and the lock
  }
  already.sort((x, y) => (x.id < y.id ? -1 : 1))
  return { added, already: already.map((s) => s.name), cleared, available: seeds.length, target }
}
