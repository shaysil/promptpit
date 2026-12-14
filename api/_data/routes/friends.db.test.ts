// Friend routes (PLAN M2.9, SPEC §6.8, §6.10; Review focus 5 and 9).
import { eq, inArray } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { DATA_ROUTES, type IncomingRequest, LIST_MAX } from '../../../shared/data-api.ts'
import type { FriendRequest, FriendState, Notification, User } from '../../../shared/domain/types.ts'
import { alertPrefs, friendRequests, friendships, notifications, profiles, user } from '../../_db/schema.ts'
import { clearContent, client, signInAgain, signUpCast, type Person } from '../../_test/cast.ts'
import { createTestDb } from '../../_test/db.ts'
import { pairOf } from '../../../shared/rules/friends.ts'
import { befriend } from '../../_test/factories.ts'
import { createTestApp, type TestApp } from '../../_test/request.ts'

type Handle = Awaited<ReturnType<typeof createTestDb>>
let handle: Handle
let app: TestApp
let a: Person, b: Person, c: Person, d: Person, e: Person
let as: (p: Person) => ReturnType<typeof client>

beforeAll(async () => {
  handle = await createTestDb()
  app = createTestApp(handle.db)
  ;[a, b, c, d, e] = (await signUpCast(app, ['Ann One', 'Bob Two', 'Cat Three', 'Dan Four', 'Eve Five'])) as [
    Person,
    Person,
    Person,
    Person,
    Person,
  ]
  as = (p) => client(app, p.cookie)
})
afterAll(async () => {
  await handle.drop()
})
beforeEach(async () => {
  await clearContent(handle.db)
  await handle.db.update(user).set({ banned: false })
})

const db = () => handle.db
const requests = () => db().select().from(friendRequests)
const pairs = () => db().select().from(friendships)
const alertsOf = (id: string) => db().select().from(notifications).where(eq(notifications.recipientId, id))
const send = (from: Person, to: Person) => as(from)<FriendRequest>('POST', DATA_ROUTES.friendRequests(), { toId: to.id })
const accept = (who: Person, id: string) => as(who)('POST', DATA_ROUTES.friendRequestAccept(id))
const decline = (who: Person, id: string) => as(who)('POST', DATA_ROUTES.friendRequestDecline(id))
const stateOf = async (viewer: Person, other: Person) =>
  (await as(viewer)<FriendState>('GET', DATA_ROUTES.friendState(other.id))).data

describe('send', () => {
  it('creates a pending request, listed as incoming, with a friend_request alert', async () => {
    const sent = await send(a, b)
    expect(sent.status).toBe(200)
    expect(sent.data).toMatchObject({ fromId: a.id, toId: b.id, status: 'pending' })
    const incoming = await as(b)<IncomingRequest[]>('GET', DATA_ROUTES.incomingRequests())
    expect(incoming.data).toEqual([{ request: sent.data, from: expect.objectContaining({ id: a.id }) }])
    expect(incoming.text).not.toMatch(/email|@x\.io/)
    expect(await alertsOf(b.id)).toEqual([
      expect.objectContaining({ type: 'friend_request', actorIds: [a.id], requestId: sent.data.id, readAt: null }),
    ])
    expect(await stateOf(a, b)).toEqual({ state: 'outgoing' })
    expect(await stateOf(b, a)).toEqual({ state: 'incoming', requestId: sent.data.id })
    expect(await stateOf(a, a)).toEqual({ state: 'self' })
  })

  it('returns the same request when sent again, also twice at once', async () => {
    const [x, y] = await Promise.all([send(a, b), send(a, b)])
    expect([x.status, y.status]).toEqual([200, 200])
    expect(x.data.id).toBe(y.data.id)
    expect((await send(a, b)).data.id).toBe(x.data.id)
    expect(await requests()).toHaveLength(1)
    expect(await alertsOf(b.id)).toHaveLength(1)
  })

  it('is 400 to yourself and 404 to an unknown person', async () => {
    expect((await send(a, a)).status).toBe(400)
    expect((await as(a)('POST', DATA_ROUTES.friendRequests(), { toId: 'nobody' })).status).toBe(404)
    expect((await as(a)('GET', DATA_ROUTES.friendState('nobody'))).status).toBe(404)
    expect(await requests()).toHaveLength(0)
  })

  it('crossed requests make them friends', async () => {
    const first = await send(a, b)
    const second = await send(b, a)
    expect(second.data).toMatchObject({ id: first.data.id, status: 'accepted' })
    expect(await requests()).toHaveLength(1)
    expect(await pairs()).toHaveLength(1)
    expect(await stateOf(a, b)).toEqual({ state: 'friends' })
    expect((await alertsOf(a.id)).map((n) => n.type)).toEqual(['friend_accept'])
  })

  it('crossed requests at the same moment make one request, one friendship and one accept alert', async () => {
    const results = await Promise.all([send(a, b), send(b, a)])
    expect(results.map((r) => r.status)).toEqual([200, 200])
    expect(await requests()).toEqual([expect.objectContaining({ status: 'accepted' })])
    expect(await pairs()).toHaveLength(1)
    const all = await db().select().from(notifications)
    expect(all.filter((n) => n.type === 'friend_accept')).toHaveLength(1)
  })

  it('to a friend creates nothing', async () => {
    await befriend(db(), a.id, b.id)
    const res = await send(a, b)
    expect(res.status).toBe(200)
    expect(res.data).toMatchObject({ status: 'accepted' })
    const [userA, userB] = [a.id, b.id].sort()
    expect(res.data.id).toBe(`friendship:${userA}:${userB}`)
    expect((await send(b, a)).data.id).toBe(res.data.id)
    expect(await requests()).toHaveLength(0)
    expect(await db().select().from(notifications)).toHaveLength(0)
  })

  it('after a decline, sending again makes a new pending request with a new alert', async () => {
    const first = (await send(a, b)).data
    await decline(b, first.id)
    const again = await send(a, b)
    expect(again.status).toBe(200)
    expect(again.data).toMatchObject({ status: 'pending' })
    expect(again.data.id).not.toBe(first.id)
    expect(await requests()).toHaveLength(2)
    expect(await alertsOf(b.id)).toEqual([expect.objectContaining({ type: 'friend_request', requestId: again.data.id, readAt: null })])
  })

  it('creates no friend_accept alert when the sender turned that type off', async () => {
    await db().update(alertPrefs).set({ friendAccept: false }).where(eq(alertPrefs.userId, a.id))
    const { data: request } = await send(a, b)
    expect((await accept(b, request.id)).status).toBe(204)
    expect(await pairs()).toHaveLength(1)
    expect(await alertsOf(a.id)).toHaveLength(0)
  })

  it('creates no alert when the recipient turned friend requests off', async () => {
    await db().update(alertPrefs).set({ friendRequest: false }).where(eq(alertPrefs.userId, b.id))
    await send(a, b)
    expect(await requests()).toHaveLength(1)
    expect(await alertsOf(b.id)).toHaveLength(0)
  })
})

describe('send rate limit', () => {
  /** `n` requests from A that count towards the limit (cancelled ones do too), dated `minutesAgo`. */
  const history = (n: number, minutesAgo: number) =>
    db()
      .insert(friendRequests)
      .values(
        Array.from({ length: n }, (_, i) => ({
          id: `old-${minutesAgo}-${i}`,
          fromId: a.id,
          toId: c.id,
          status: 'cancelled',
          createdAt: new Date(Date.now() - minutesAgo * 60_000),
        })),
      )

  it('allows 20 in 10 minutes, then 429 with nothing created; others are not affected', async () => {
    await history(19, 5)
    expect((await send(a, b)).status).toBe(200)
    const over = await send(a, d)
    expect(over.status).toBe(429)
    expect(over.error?.code).toBe('rate_limited')
    expect(await requests()).toHaveLength(20)
    expect(await alertsOf(d.id)).toHaveLength(0)
    // Repeating a pending request and accepting by sending create no new request, so they still work.
    expect((await send(a, b)).status).toBe(200)
    await send(e, a)
    expect((await send(a, e)).data).toMatchObject({ status: 'accepted' })
    expect((await send(b, d)).status).toBe(200)
  })

  it('holds for sends at the same moment, and forgets requests older than the window', async () => {
    await history(30, 11)
    await history(19, 5)
    const results = await Promise.all([send(a, b), send(a, d), send(a, e)])
    expect(results.map((r) => r.status).sort()).toEqual([200, 429, 429])
  })
})

describe('accept, decline, cancel, unfriend', () => {
  it('accept makes the friendship, alerts the sender and keeps the request linked to the recipient’s alert', async () => {
    const { data: request } = await send(a, b)
    const res = await accept(b, request.id)
    expect(res.status).toBe(204)
    expect(await pairs()).toHaveLength(1)
    expect(await stateOf(b, a)).toEqual({ state: 'friends' })
    expect(await alertsOf(a.id)).toEqual([expect.objectContaining({ type: 'friend_accept', actorIds: [b.id] })])
    const [theirs] = (await as(b)<Notification[]>('GET', DATA_ROUTES.notifications())).data
    expect(theirs).toMatchObject({ type: 'friend_request', requestId: request.id })
    const [row] = await requests()
    expect(row).toMatchObject({ status: 'accepted' })
    expect(row!.respondedAt).not.toBeNull()
  })

  it('accept twice at once, from two devices: one friendship and one friend_accept alert', async () => {
    const { data: request } = await send(a, b)
    const other = client(app, await signInAgain(app, b))
    const [x, y] = await Promise.all([accept(b, request.id), other('POST', DATA_ROUTES.friendRequestAccept(request.id))])
    expect([x.status, y.status]).toEqual([204, 204])
    expect((await accept(b, request.id)).status).toBe(204)
    expect(await pairs()).toHaveLength(1)
    expect(await alertsOf(a.id)).toHaveLength(1)
  })

  it('a repeated accept after an unfriend does not bring the friendship back', async () => {
    const { data: request } = await send(a, b)
    await accept(b, request.id)
    await as(a)('DELETE', DATA_ROUTES.friend(b.id))
    expect((await accept(b, request.id)).status).toBe(204)
    expect(await pairs()).toHaveLength(0)
  })

  it('accepting or declining someone else’s request is 403 and changes nothing; an unknown one is 404', async () => {
    const { data: request } = await send(a, b)
    for (const actor of [a, c]) {
      expect((await accept(actor, request.id)).status).toBe(403)
      expect((await decline(actor, request.id)).status).toBe(403)
    }
    expect((await requests())[0]).toMatchObject({ status: 'pending', respondedAt: null })
    expect(await pairs()).toHaveLength(0)
    expect(await alertsOf(b.id)).toHaveLength(1)
    expect((await accept(b, 'nope')).status).toBe(404)
    expect((await decline(b, 'nope')).status).toBe(404)
  })

  it('decline: state none, the alert is gone, a repeat is a no-op and a later accept is 409', async () => {
    const { data: request } = await send(a, b)
    expect((await decline(b, request.id)).status).toBe(204)
    expect((await decline(b, request.id)).status).toBe(204)
    expect(await stateOf(b, a)).toEqual({ state: 'none' })
    expect(await alertsOf(b.id)).toHaveLength(0)
    expect((await accept(b, request.id)).status).toBe(409)
    expect(await pairs()).toHaveLength(0)
  })

  it('declining an accepted request is 409', async () => {
    const { data: request } = await send(a, b)
    await accept(b, request.id)
    expect((await decline(b, request.id)).status).toBe(409)
    expect(await stateOf(a, b)).toEqual({ state: 'friends' })
  })

  it('cancel removes the request’s alert; only your own request can be cancelled', async () => {
    const { data: request } = await send(a, b)
    // Neither the recipient nor a third person can cancel A's request: they only reach their own.
    expect((await as(b)('DELETE', DATA_ROUTES.friendRequestTo(a.id))).status).toBe(204)
    expect((await as(c)('DELETE', DATA_ROUTES.friendRequestTo(b.id))).status).toBe(204)
    expect((await requests())[0]).toMatchObject({ status: 'pending' })
    expect(await alertsOf(b.id)).toHaveLength(1)

    expect((await as(a)('DELETE', DATA_ROUTES.friendRequestTo(b.id))).status).toBe(204)
    expect((await requests())[0]).toMatchObject({ status: 'cancelled' })
    expect(await alertsOf(b.id)).toHaveLength(0)
    expect((await accept(b, request.id)).status).toBe(409)
    // A new request after a cancel is a new row with a new alert.
    expect((await send(a, b)).data.id).not.toBe(request.id)
    expect(await alertsOf(b.id)).toHaveLength(1)
  })

  it('unfriend reads as none from both sides and is idempotent', async () => {
    await befriend(db(), a.id, b.id)
    expect((await as(b)('DELETE', DATA_ROUTES.friend(a.id))).status).toBe(204)
    expect((await as(b)('DELETE', DATA_ROUTES.friend(a.id))).status).toBe(204)
    expect(await stateOf(a, b)).toEqual({ state: 'none' })
  })
})

describe('suggestions', () => {
  it('excludes self, friends and pending requests, ordered by mutual friends then name', async () => {
    // A is friends with B. E and D are friends of B (1 mutual each); C has none.
    await befriend(db(), a.id, b.id)
    await befriend(db(), b.id, e.id)
    await befriend(db(), b.id, d.id)
    const all = await as(a)<User[]>('GET', DATA_ROUTES.friendSuggestions())
    expect(all.data.map((u) => u.id)).toEqual([d.id, e.id, c.id])
    expect(all.text).not.toMatch(/email|@x\.io/)
    expect((await as(a)<User[]>('GET', DATA_ROUTES.friendSuggestions(1))).data.map((u) => u.id)).toEqual([d.id])

    await send(a, d)
    await send(e, a)
    expect((await as(a)<User[]>('GET', DATA_ROUTES.friendSuggestions())).data.map((u) => u.id)).toEqual([c.id])
  })

  it('refuses a limit over the cap', async () => {
    expect((await as(a)('GET', DATA_ROUTES.friendSuggestions(51))).status).toBe(400)
  })
})

// An admin-blocked account (SPEC §6.12) is left out of every list that offers people for a new interaction; the friendship and
// request rows stay, so unblocking brings everything back.
describe('admin-blocked people', () => {
  const setBanned = (p: Person, banned: boolean) => db().update(user).set({ banned }).where(eq(user.id, p.id))
  const friendsOf = async (viewer: Person, of: Person) => (await as(viewer)<User[]>('GET', DATA_ROUTES.userFriends(of.id))).data.map((u) => u.id)
  const idsOf = async (viewer: Person, of: Person) => (await as(viewer)<string[]>('GET', DATA_ROUTES.userFriendIds(of.id))).data

  it('friends and friend-ids leave a blocked friend out for everyone, and unblocking brings them back', async () => {
    await befriend(db(), a.id, b.id)
    await befriend(db(), a.id, c.id)
    await befriend(db(), b.id, c.id)
    await setBanned(b, true)
    expect(await friendsOf(a, a)).toEqual([c.id])
    expect(await friendsOf(d, a)).toEqual([c.id])
    expect(await friendsOf(a, c)).toEqual([a.id])
    expect(await idsOf(a, a)).toEqual([c.id])
    expect(await pairs()).toHaveLength(3)
    await setBanned(b, false)
    expect(await friendsOf(a, a)).toEqual([b.id, c.id])
    expect((await idsOf(a, a)).sort()).toEqual([b.id, c.id].sort())
  })

  it('suggestions do not offer a blocked person, and offer them again after unblocking', async () => {
    await setBanned(c, true)
    expect((await as(a)<User[]>('GET', DATA_ROUTES.friendSuggestions())).data.map((u) => u.id)).toEqual([b.id, d.id, e.id])
    await setBanned(c, false)
    expect((await as(a)<User[]>('GET', DATA_ROUTES.friendSuggestions())).data.map((u) => u.id)).toEqual([b.id, c.id, d.id, e.id])
  })

  it('incoming requests hide a blocked sender, keep the row and the request comes back when unblocked', async () => {
    const sent = await send(b, a)
    await setBanned(b, true)
    expect((await as(a)<IncomingRequest[]>('GET', DATA_ROUTES.incomingRequests())).data).toEqual([])
    // Not listed, so not answerable either: the accept is refused with the reason blocked and nothing changes.
    const accepted = await accept(a, sent.data.id)
    expect(accepted.status).toBe(403)
    expect(accepted.error?.reason).toBe('blocked')
    expect(await pairs()).toHaveLength(0)
    expect((await requests())[0]).toMatchObject({ status: 'pending' })
    await setBanned(b, false)
    expect((await as(a)<IncomingRequest[]>('GET', DATA_ROUTES.incomingRequests())).data).toHaveLength(1)
    expect((await accept(a, sent.data.id)).status).toBe(204)
  })

  it('a request to a blocked person is refused with the reason blocked and creates nothing', async () => {
    await setBanned(b, true)
    const res = await send(a, b)
    expect(res.status).toBe(403)
    expect(res.error?.reason).toBe('blocked')
    expect(await requests()).toHaveLength(0)
    expect(await alertsOf(b.id)).toHaveLength(0)
  })

  it('a blocked sender’s request can still be declined, and your own request to a later-blocked person cancelled', async () => {
    const incoming = await send(b, a)
    const outgoing = await send(a, c)
    await setBanned(b, true)
    await setBanned(c, true)
    expect((await decline(a, incoming.data.id)).status).toBe(204)
    expect((await as(a)('DELETE', DATA_ROUTES.friendRequestTo(c.id))).status).toBe(204)
    expect((await requests()).map((r) => r.status).sort()).toEqual(['cancelled', 'declined'])
    expect(outgoing.data.status).toBe('pending')
  })

  it('a repeated Add to a blocked friend is refused too (403 blocked, by design) and changes nothing', async () => {
    await befriend(db(), a.id, b.id)
    await setBanned(b, true)
    const res = await send(a, b)
    expect(res.status).toBe(403)
    expect(res.error?.reason).toBe('blocked')
    expect(await pairs()).toHaveLength(1)
  })

  it('friend-ids cuts at the cap after leaving the blocked out, keeping the newest of the rest', async () => {
    const start = Date.now() - 3_600_000
    const ids = Array.from({ length: LIST_MAX + 3 }, (_, i) => `f-cap-${String(i).padStart(3, '0')}`)
    await db().insert(user).values(ids.map((id) => ({ id, name: id, email: `${id}@test.invalid`, banned: id >= ids[LIST_MAX + 1]! })))
    try {
      await db().insert(profiles).values(ids.map((userId) => ({ userId, handle: userId })))
      await db().insert(friendships).values(ids.map((id, i) => ({ ...pairOf(a.id, id), since: new Date(start + i * 1000) })))
      const res = await idsOf(d, a)
      // The two newest are blocked: 501 are left, the newest 500 of them come back, the oldest one is cut.
      expect(res).toHaveLength(LIST_MAX)
      expect(res[0]).toBe(ids[LIST_MAX]!)
      expect(res[LIST_MAX - 1]).toBe(ids[1]!)
    } finally {
      await db().delete(friendships).where(inArray(friendships.userA, [a.id, ...ids]))
      await db().delete(user).where(inArray(user.id, ids))
    }
  })

  it('a blocked friend can still be unfriended', async () => {
    await befriend(db(), a.id, b.id)
    await setBanned(b, true)
    expect((await as(a)('DELETE', DATA_ROUTES.friend(b.id))).status).toBe(204)
    expect(await pairs()).toHaveLength(0)
  })
})
