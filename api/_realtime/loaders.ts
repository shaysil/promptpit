// The database reads behind the hub's caches (RC-spec "Hub", PLAN RC.9). The hub calls them only on a cache miss (RC ruling 4),
// so an idle socket never wakes the database. A missing row answers the safe way: no members, no friends, presence off, blocked.
import { and, eq, isNull, or } from 'drizzle-orm'
import { type Db, getDb } from '../_db/client.ts'
import { conversationMembers, friendships, profiles, user } from '../_db/schema.ts'
import { getHub, type Hub, type HubLoaders } from './hub.ts'

/** `db` is a thunk so that importing this file opens no pool (`getDb()` throws under Vitest). */
export function dbLoaders(db: () => Db): HubLoaders {
  return {
    async members(conversationId) {
      const rows = await db()
        .select({ userId: conversationMembers.userId, joinedAt: conversationMembers.joinedAt })
        .from(conversationMembers)
        .where(and(eq(conversationMembers.conversationId, conversationId), isNull(conversationMembers.leftAt)))
      return rows.map((r) => ({ userId: r.userId, joinedAt: r.joinedAt.toISOString() }))
    },
    async friends(userId) {
      const rows = await db()
        .select({ a: friendships.userA, b: friendships.userB })
        .from(friendships)
        .where(or(eq(friendships.userA, userId), eq(friendships.userB, userId)))
      return rows.map((r) => (r.a === userId ? r.b : r.a))
    },
    async showsOnline(userId) {
      const [row] = await db().select({ on: profiles.showOnline }).from(profiles).where(eq(profiles.userId, userId))
      return row?.on ?? false
    },
    async blocked(userId) {
      const [row] = await db().select({ banned: user.banned }).from(user).where(eq(user.id, userId))
      return row === undefined || row.banned === true
    },
  }
}

const INSTALLED = Symbol.for('promptpit.realtime.loaders')

/**
 * The process's hub with the database loaders set, once (RC ruling 4: `getHub()` starts fail-closed and sends nothing until its loaders
 * are set, and `createHub` is never called again). The production server calls it at startup; the data routes, the auth entry and the
 * upgrade handler reach the hub through it, so the dev bridge, which has no startup hook, gets the same hub on first use. The marker is
 * on `globalThis` like the hub, so a second copy of this module (dev bridge `ssrLoadModule`, RC ruling 14) does not install twice.
 */
export function liveHub(db: () => Db = getDb): Hub {
  const hub = getHub()
  const g = globalThis as { [INSTALLED]?: WeakSet<Hub> }
  const done = (g[INSTALLED] ??= new WeakSet<Hub>())
  if (!done.has(hub)) {
    done.add(hub)
    hub.setLoaders(dbLoaders(db))
  }
  return hub
}
