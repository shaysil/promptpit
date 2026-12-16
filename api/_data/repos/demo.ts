// The demo tools on the server (PLAN M2.12, SPEC §6.11): act as anyone, simulate seeded people's activity, reset the
// seed. Local development against a local database only: routes/dev.ts refuses them everywhere else (404). Server-only;
// takes an injected Db and Auth.
//
// Act as uses Better Auth's internal adapter (not the admin plugin's impersonation, which needs an admin session and
// marks the session as impersonated): it creates an ordinary session row for the person and signs its token into the
// session cookie the same way the library does, so every later request sees a normal sign-in.
import { makeSignature } from 'better-auth/crypto'
import { and, asc, desc, eq, inArray, ne, or } from 'drizzle-orm'
import { DataError } from '../../../shared/domain/errors.ts'
import type { Auth } from '../../_auth/auth.ts'
import type { BlobStore } from '../../_lib/blob-store.ts'
import type { SessionUser } from '../../_auth/session.ts'
import type { Db } from '../../_db/client.ts'
import { conversationMembers, friendships, likes, posts, profiles, user } from '../../_db/schema.ts'
import { applyWelcomePackage, SEED_MEDIA_FILES, seed } from '../../_db/seed/index.ts'
import { seedReactionFor } from '../../_db/seed/reactions.ts'
import { deleteMediaObjects, ORPHANS_COMMAND, unseedRows } from '../../_db/unseed.ts'
import { WS_CLOSE } from '../../../shared/rules/realtime.ts'
import { publisherOf } from '../../_realtime/publisher.ts'
import type { RouteDeps } from '../routes/deps.ts'
import { createCommentsServer } from './comments.ts'
import { createFriendsServer } from './friends.ts'
import { createLikesServer } from './likes.ts'
import { requirePerson } from './people.ts'

/** How many of the target's newest posts the seeded people pick from. */
const RECENT_POSTS = 10
const LIKES_PER_RUN = 2
/** Comment bodies for simulated activity, in both languages like the seed. */
const COMMENTS = [
  'This is really useful, thanks for sharing.',
  'Trying this tonight. Did you change anything for a bigger repo?',
  'Saved. The step-by-step part is the trick.',
  'מעולה, תודה ששיתפת!',
  'ניסיתי את זה היום ועבד מצוין.',
] as const

function pick<T>(items: readonly T[], rng: () => number): T {
  return items[Math.min(items.length - 1, Math.floor(rng() * items.length))]!
}

function shuffle<T>(items: readonly T[], rng: () => number): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.floor(rng() * (i + 1)))
    ;[out[i], out[j]] = [out[j]!, out[i]!]
  }
  return out
}

/** `name=value; Max-Age=..; Path=/; HttpOnly; SameSite=Lax[; Secure]`, from the library's own cookie settings. */
function serializeCookie(
  name: string,
  value: string,
  attributes: { maxAge?: number | undefined; path?: string | undefined; httpOnly?: boolean | undefined; secure?: boolean | undefined; sameSite?: string | boolean | undefined },
): string {
  const parts = [`${name}=${value}`]
  if (typeof attributes.maxAge === 'number') parts.push(`Max-Age=${Math.floor(attributes.maxAge)}`)
  parts.push(`Path=${attributes.path ?? '/'}`)
  if (attributes.httpOnly !== false) parts.push('HttpOnly')
  if (attributes.secure) parts.push('Secure')
  const sameSite = typeof attributes.sameSite === 'string' ? attributes.sameSite : 'lax'
  parts.push(`SameSite=${sameSite.charAt(0).toUpperCase()}${sameSite.slice(1).toLowerCase()}`)
  return parts.join('; ')
}

export function createDemoServer(
  db: Db,
  // `blobs`: the store of the seed images (IM.21). With none (or `undefined`), reset seeds without the image posts and avatars.
  opts: { auth: Auth; rng?: () => number; now?: () => Date; hub?: RouteDeps['hub']; blobs?: () => BlobStore | undefined },
) {
  const now = () => opts.now?.() ?? new Date()
  const rng = opts.rng ?? Math.random
  // The simulated people publish like the real ones: the target's tabs hear of the alerts (RC.10).
  const live = { now, ...(opts.hub ? { hub: opts.hub } : {}) }
  const likesServer = createLikesServer(db, live)
  const commentsServer = createCommentsServer(db, live)
  const friendsServer = createFriendsServer(db, live)

  /** Runs one simulated action; a refusal by the rules (rate limit, gone post) is skipped, not an error. */
  const attempt = async (action: () => Promise<unknown>): Promise<boolean> => {
    try {
      await action()
      return true
    } catch (error) {
      if (error instanceof DataError) return false
      throw error
    }
  }

  return {
    /** A Set-Cookie header for a fresh session of `userId` (anyone with a profile, seed person or account). */
    async actAs(userId: string): Promise<Headers> {
      const [row] = await db
        .select({ id: user.id, banned: user.banned })
        .from(user)
        .innerJoin(profiles, eq(profiles.userId, user.id))
        .where(eq(user.id, userId))
      if (!row) throw new DataError('not_found', 'Person not found')
      if (row.banned) throw new DataError('forbidden', 'This account is blocked')
      const ctx = await opts.auth.$context
      const created = await ctx.internalAdapter.createSession(userId)
      const { name, attributes } = ctx.authCookies.sessionToken
      const value = encodeURIComponent(`${created.token}.${await makeSignature(created.token, ctx.secret)}`)
      return new Headers({ 'Set-Cookie': serializeCookie(name, value, attributes) })
    },

    /**
     * Seeded people like two of the target's recent posts, comment on one and send a friend request (when one of them
     * has no tie to the target yet), through the same server repositories as the app (about a quarter of the likes are reactions, by the seed's rule), so every rule and alert applies.
     * Returns how many actions went through.
     */
    async simulate(targetUserId: string): Promise<number> {
      await requirePerson(db, targetUserId)
      const people = await db
        .select({ id: user.id, email: user.email })
        .from(user)
        .innerJoin(profiles, eq(profiles.userId, user.id))
        .where(and(eq(profiles.isSeed, true), ne(user.id, targetUserId)))
        .orderBy(asc(user.id))
      if (people.length === 0) return 0
      const actors: SessionUser[] = shuffle(people, rng).map((p) => ({ userId: p.id, email: p.email, role: 'member' }))
      const recent = await db
        .select({ id: posts.id })
        .from(posts)
        .where(eq(posts.authorId, targetUserId))
        .orderBy(desc(posts.createdAt), desc(posts.id))
        .limit(RECENT_POSTS)

      let actions = 0
      if (recent.length > 0) {
        let liked = 0
        for (const actor of actors) {
          if (liked >= LIKES_PER_RUN) break
          const post = pick(recent, rng)
          const [has] = await db
            .select({ id: likes.userId })
            .from(likes)
            .where(and(eq(likes.postId, post.id), eq(likes.userId, actor.userId)))
          if (has) continue
          if (await attempt(() => likesServer.like(actor, post.id, seedReactionFor(`${post.id}:${actor.userId}`)))) liked += 1
        }
        actions += liked
        if (await attempt(() => commentsServer.add(pick(actors, rng), pick(recent, rng).id, pick(COMMENTS, rng)))) actions += 1
      }
      for (const actor of actors) {
        const { state } = await friendsServer.state(actor, targetUserId)
        if (state !== 'none') continue
        if (await attempt(() => friendsServer.send(actor, targetUserId))) {
          actions += 1
          break
        }
      }
      return actions
    },

    /**
     * Removes and re-inserts the seed (unseed recounts the posts that stay). Local accounts and their posts stay, and
     * each gets its welcome package again (seed friends and the pending request, which unseed took with the seed).
     */
    async reset(): Promise<number> {
      // The seed people are deleted: their sockets close and the hub forgets them, their friends and their conversations (RC.7).
      const gone = (await db.select({ id: profiles.userId }).from(profiles).where(eq(profiles.isSeed, true))).map((r) => r.id)
      const friends =
        gone.length === 0
          ? []
          : (await db.select().from(friendships).where(or(inArray(friendships.userA, gone), inArray(friendships.userB, gone)))).flatMap((f) => [f.userA, f.userB])
      const seats =
        gone.length === 0 ? [] : (await db.select({ id: conversationMembers.conversationId }).from(conversationMembers).where(inArray(conversationMembers.userId, gone))).map((r) => r.id)
      const blobs = opts.blobs?.()
      const removed = await unseedRows(db) // rows only: the bucket is touched last, so a bucket failure cannot stop the reset
      // Right after the commit, nothing awaited in between: the deleted people's sockets close (they would otherwise keep receiving).
      const hub = publisherOf(opts)
      const guarded = (what: string, run: () => void) => {
        try {
          run()
        } catch (error) {
          console.error(`[realtime] reset ${what} failed (${error instanceof Error ? error.name : typeof error})`)
        }
      }
      guarded('close', () => {
        for (const id of gone) hub.closeUser(id, WS_CLOSE.sessionEnded)
      })
      let inserted = 0
      const locals: string[] = []
      try {
        const at = now()
        inserted = (await seed(db, at, blobs ? { blobs } : {})).inserted
        locals.push(...(await db.select({ id: profiles.userId }).from(profiles).where(eq(profiles.isSeed, false)).orderBy(asc(profiles.userId))).map((r) => r.id))
        for (const id of locals) await applyWelcomePackage(db, id, at)
      } finally {
        // What the hub cached (member lists, friend lists) is wrong now: the seed came back under the same ids, and the welcome
        // package gave the local accounts new friends. Forget it all AFTER the new rows are in, or a load in between would keep the old.
        guarded('invalidate', () => {
          for (const id of new Set(seats)) hub.invalidateConversation(id)
          for (const id of new Set([...gone, ...friends, ...locals])) hub.invalidateUser(id)
        })
      }
      // The objects of the deleted images, last. The seed just wrote its own again under the same keys: keep those. What is left
      // (a chat image a seed person sent while acted as) goes; a failure only logs its name, and media:orphans removes the rest.
      const kept = new Set(SEED_MEDIA_FILES.map((f) => f.id))
      const stale = removed.mediaIds.filter((id) => !kept.has(id))
      if (!blobs) {
        if (removed.mediaIds.length > 0) console.error(`[seed] reset: no blob store, so the objects of ${removed.mediaIds.length} images stay in the bucket (${ORPHANS_COMMAND} removes them)`)
      } else {
        try {
          await deleteMediaObjects(blobs, stale)
        } catch (error) {
          const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error
          console.error(`[seed] reset: image objects not deleted (${cause instanceof Error ? cause.name : typeof cause}); ${ORPHANS_COMMAND} removes them`)
        }
      }
      return inserted
    },
  }
}

export type DemoServer = ReturnType<typeof createDemoServer>
