// Saves, ratings, reviews, uses, alerts and live events of a listing (PLAN MK.6, MK-spec §3, §4). Real Better Auth and Postgres; a
// recording publisher shows exactly what each request sent. Review focus 1 (reputation gaming) and 2 (used-count idempotence).
import { and, eq, sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { DATA_ROUTES, type NotificationWire } from '../../../shared/data-api.ts'
import type { ListingInput } from '../../../shared/domain/types.ts'
import {
  MARKET_ROUTES,
  type ListingWire,
  type MarketPageWire,
  type RatingResult,
  type RatingsPageWire,
  type SaveResult,
} from '../../../shared/market-api.ts'
import { ratingDisplay } from '../../../shared/rules/market.ts'
import { listingRatings, listingSaves, listingUses, listings, marketActions, notifications, posts } from '../../_db/schema.ts'
import type { Hub } from '../../_realtime/hub.ts'
import { recordingPublisher } from '../../_realtime/publisher.ts'
import { clearContent, client, signUpCast, type Person } from '../../_test/cast.ts'
import { createTestDb } from '../../_test/db.ts'
import { makeCodePost, makeListing, makePost, makeUser } from '../../_test/factories.ts'
import { createTestApp, type TestApp } from '../../_test/request.ts'

type Handle = Awaited<ReturnType<typeof createTestDb>>
type TestHub = ReturnType<typeof recordingPublisher> & Pick<Hub, 'onlineFriends' | 'isMember'>
const makeRecorder = (): TestHub => Object.assign(recordingPublisher(), { onlineFriends: async () => [] as string[], isMember: async () => true })

let handle: Handle
let app: TestApp
let admin: Person, a: Person, b: Person, c: Person
let as: (p: Person) => ReturnType<typeof client>
let rec: TestHub

/** A new route set: the in-memory use limiter starts empty. */
const renew = () => {
  app = createTestApp(handle.db, { hub: () => rec })
}
beforeAll(async () => {
  handle = await createTestDb()
  rec = makeRecorder()
  renew()
  ;[admin, a, b, c] = (await signUpCast(app, ['Owner Admin', 'Ava Author', 'Ben Reader', 'Cy Third'])) as [Person, Person, Person, Person]
  as = (p) => client(app, p.cookie)
})
afterAll(async () => {
  await handle.drop()
})
beforeEach(async () => {
  await clearContent(handle.db)
  await handle.db.delete(marketActions)
  await handle.db.execute(sql`update alert_prefs set listing_saved = true, listing_reviewed = true`)
  rec = makeRecorder()
  renew()
})

const db = () => handle.db
const quiet = () => {
  rec.calls.length = 0
  rec.events.length = 0
}
const changed = (postId: string) => ({ t: 'listing.changed', postId })
const listingEvents = () => rec.events.filter((e) => e.t === 'listing.changed')
/** Who the listing.changed publishes skip (the second argument of `publish`). */
const skipped = () => rec.calls.flatMap((x) => (x.op === 'publish' && x.event.t === 'listing.changed' ? [x.recipientId] : []))

/** A listed code post of `author`. */
async function listed(author: Person = a, over: { unlisted?: boolean; ratingCount?: number; ratingSum?: number } = {}): Promise<string> {
  const { unlisted, ...counters } = over
  const post = await makeCodePost(db(), author.id)
  await makeListing(db(), post.id, { ...counters, ...(unlisted ? { unlistedAt: new Date() } : {}) })
  return post.id
}
const row = async (postId: string) => (await db().select().from(listings).where(eq(listings.postId, postId)))[0]!
const alertsOf = async (p: Person) => (await as(p)<NotificationWire[]>('GET', DATA_ROUTES.notifications())).data
const alertRows = (p: Person, type: string) =>
  db().select().from(notifications).where(and(eq(notifications.recipientId, p.id), eq(notifications.type, type)))
const save = (p: Person, postId: string) => as(p)<SaveResult>('PUT', MARKET_ROUTES.listingSave(postId))
const unsave = (p: Person, postId: string) => as(p)<SaveResult>('DELETE', MARKET_ROUTES.listingSave(postId))
const rate = (p: Person, postId: string, stars: number, review?: string) =>
  as(p)<RatingResult>('PUT', MARKET_ROUTES.listingRating(postId), { stars, ...(review !== undefined ? { review } : {}) })
const unrate = (p: Person, postId: string) => as(p)<RatingResult>('DELETE', MARKET_ROUTES.listingRating(postId))
const use = (p: Person, postId: string, via: string = 'copy') => as(p)('POST', MARKET_ROUTES.listingUse(postId), { via })
const setPref = (p: Person, patch: object) => as(p)('PATCH', DATA_ROUTES.alertPrefs(), patch)

describe('listing routes', () => {
  it('need a session', async () => {
    const postId = await listed()
    const anon = client(app)
    for (const [method, path] of [
      ['GET', MARKET_ROUTES.listing(postId)],
      ['PUT', MARKET_ROUTES.listingSave(postId)],
      ['DELETE', MARKET_ROUTES.listingSave(postId)],
      ['PUT', MARKET_ROUTES.listingRating(postId)],
      ['DELETE', MARKET_ROUTES.listingRating(postId)],
      ['GET', MARKET_ROUTES.listingRatings(postId)],
      ['DELETE', MARKET_ROUTES.listingRatingOf(postId, b.id)],
      ['POST', MARKET_ROUTES.listingUse(postId)],
    ] as const) {
      expect((await anon(method, path, method === 'PUT' || method === 'POST' ? {} : undefined)).status, `${method} ${path}`).toBe(401)
    }
  })
})

describe('GET listings/:id', () => {
  it('answers the listing with the viewer own save and rating', async () => {
    const postId = await listed()
    await save(b, postId)
    await rate(b, postId, 4, 'Nice one')
    const mine = await as(b)<ListingWire>('GET', MARKET_ROUTES.listing(postId))
    expect(mine.status).toBe(200)
    expect(mine.data).toMatchObject({ postId, listed: true, viewerSaved: true, viewerRating: { stars: 4, review: 'Nice one' }, saveCount: 1, ratingCount: 1, ratingSum: 4 })
    const other = await as(c)<ListingWire>('GET', MARKET_ROUTES.listing(postId))
    expect(other.data.viewerSaved).toBe(false)
    expect(other.data.viewerRating).toBeUndefined()
  })

  it('shows the author an unlisted listing and hides it from everyone else (not_found)', async () => {
    const postId = await listed(a, { unlisted: true })
    const own = await as(a)<ListingWire>('GET', MARKET_ROUTES.listing(postId))
    expect(own.data).toMatchObject({ listed: false, viewerSaved: false })
    expect((await as(b)('GET', MARKET_ROUTES.listing(postId))).error?.code).toBe('not_found')
    expect((await as(admin)('GET', MARKET_ROUTES.listing(postId))).error?.code).toBe('not_found')
  })

  it('answers not_found for a post that is no listing, and for no post', async () => {
    const plain = await makePost(db(), a.id, { type: 'text', caption: 'hi' })
    expect((await as(b)('GET', MARKET_ROUTES.listing(plain.id))).status).toBe(404)
    expect((await as(b)('GET', MARKET_ROUTES.listing('nope'))).status).toBe(404)
  })
})

describe('save', () => {
  it('saves once whatever the repeats, counts the rows and answers the new count', async () => {
    const postId = await listed()
    const first = await save(b, postId)
    expect(first.status).toBe(200)
    expect(first.data).toEqual({ saved: true, saveCount: 1 })
    expect((await save(b, postId)).data).toEqual({ saved: true, saveCount: 1 })
    expect((await save(c, postId)).data).toEqual({ saved: true, saveCount: 2 })
    expect((await row(postId)).saveCount).toBe(2)
    expect((await unsave(b, postId)).data).toEqual({ saved: false, saveCount: 1 })
    expect((await unsave(b, postId)).data).toEqual({ saved: false, saveCount: 1 }) // none to remove is fine
    expect(await db().select().from(listingSaves).where(eq(listingSaves.postId, postId))).toHaveLength(1)
  })

  it('refuses the author (forbidden, own_listing) and records nothing', async () => {
    const postId = await listed()
    const res = await save(a, postId)
    expect(res.status).toBe(403)
    expect(res.error).toMatchObject({ code: 'forbidden', reason: 'own_listing' })
    expect((await unsave(a, postId)).error?.reason).toBe('own_listing')
    expect(await db().select().from(listingSaves)).toHaveLength(0)
    expect((await row(postId)).saveCount).toBe(0)
  })

  it('answers not_found while the listing is unlisted, and for a post with no listing', async () => {
    const off = await listed(a, { unlisted: true })
    expect((await save(b, off)).error?.code).toBe('not_found')
    expect((await unsave(b, off)).error?.code).toBe('not_found')
    const plain = await makePost(db(), a.id, { type: 'text', caption: 'hi' })
    expect((await save(b, plain.id)).error?.code).toBe('not_found')
    expect((await save(b, 'nope')).error?.code).toBe('not_found')
    expect(await db().select().from(listingSaves)).toHaveLength(0)
  })

  it('keeps a save made before the listing was removed from the market', async () => {
    const postId = await listed()
    await save(b, postId)
    await as(a)('DELETE', MARKET_ROUTES.postListing(postId))
    expect((await row(postId)).saveCount).toBe(1)
    expect(await db().select().from(listingSaves)).toHaveLength(1)
  })

  it('concurrent saves by one person make one row, one count and one alert actor', async () => {
    const postId = await listed()
    const replies = await Promise.all(Array.from({ length: 6 }, () => save(b, postId)))
    expect(replies.map((r) => r.status)).toEqual(Array(6).fill(200))
    expect(await db().select().from(listingSaves).where(eq(listingSaves.postId, postId))).toHaveLength(1)
    expect((await row(postId)).saveCount).toBe(1)
    const alerts = await alertRows(a, 'listing_saved')
    expect(alerts).toHaveLength(1)
    expect(alerts[0]!.actorIds).toEqual([b.id])
  })

  it('concurrent saves by several people count every one', async () => {
    const postId = await listed()
    await Promise.all([b, c, admin].map((p) => save(p, postId)))
    expect((await row(postId)).saveCount).toBe(3)
    const alerts = await alertRows(a, 'listing_saved')
    expect(alerts).toHaveLength(1)
    expect([...alerts[0]!.actorIds].sort()).toEqual([admin.id, b.id, c.id].sort())
  })
})

describe('save alerts', () => {
  it('groups saves into one unread alert (newest first), and an unsave takes the person out; the last one deletes it', async () => {
    const postId = await listed()
    await save(b, postId)
    await save(c, postId)
    let list = (await alertsOf(a)).filter((n) => n.type === 'listing_saved')
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ postId, actorIds: [c.id, b.id] })
    await unsave(b, postId)
    list = (await alertsOf(a)).filter((n) => n.type === 'listing_saved')
    expect(list[0]!.actorIds).toEqual([c.id])
    await unsave(c, postId)
    expect(await alertRows(a, 'listing_saved')).toHaveLength(0)
  })

  it('sends no alert when the author turned listing_saved off, and still counts the save', async () => {
    const postId = await listed()
    expect((await setPref(a, { listing_saved: false })).status).toBe(200)
    await save(b, postId)
    expect(await alertRows(a, 'listing_saved')).toHaveLength(0)
    expect((await row(postId)).saveCount).toBe(1)
  })

  it('leaves a read alert alone: a later save starts a new group', async () => {
    const postId = await listed()
    await save(b, postId)
    await as(a)('POST', DATA_ROUTES.notificationsReadAll())
    await save(c, postId)
    const rows = await alertRows(a, 'listing_saved')
    expect(rows).toHaveLength(2)
    expect(rows.filter((r) => r.readAt === null)).toHaveLength(1)
  })
})

describe('rating', () => {
  it('stores one rating per person, changeable, with the totals recounted', async () => {
    const postId = await listed()
    const first = await rate(b, postId, 4, 'Handy')
    expect(first.status).toBe(200)
    expect(first.data).toEqual({ ratingCount: 1, ratingSum: 4 })
    let [stored] = await db().select().from(listingRatings).where(eq(listingRatings.postId, postId))
    expect(stored).toMatchObject({ userId: b.id, stars: 4, review: 'Handy', editedAt: null })
    expect((await rate(c, postId, 2)).data).toEqual({ ratingCount: 2, ratingSum: 6 })
    expect((await rate(b, postId, 5, 'Handy')).data).toEqual({ ratingCount: 2, ratingSum: 7 })
    ;[stored] = await db().select().from(listingRatings).where(and(eq(listingRatings.postId, postId), eq(listingRatings.userId, b.id)))
    expect(stored!.stars).toBe(5)
    expect(stored!.editedAt).toBeInstanceOf(Date)
    expect(await db().select().from(listingRatings).where(eq(listingRatings.postId, postId))).toHaveLength(2)
  })

  it('does not touch edited_at when the same rating is sent again', async () => {
    const postId = await listed()
    await rate(b, postId, 4, 'Same')
    await rate(b, postId, 4, 'Same')
    const [stored] = await db().select().from(listingRatings).where(eq(listingRatings.postId, postId))
    expect(stored!.editedAt).toBeNull()
  })

  it('removes the review text when it is sent empty, and counts that as an edit', async () => {
    const postId = await listed()
    await rate(b, postId, 4, 'Words')
    await rate(b, postId, 4)
    const [stored] = await db().select().from(listingRatings).where(eq(listingRatings.postId, postId))
    expect(stored).toMatchObject({ stars: 4, review: null })
    expect(stored!.editedAt).toBeInstanceOf(Date)
  })

  it('refuses the author (forbidden, own_listing) and records nothing', async () => {
    const postId = await listed()
    const res = await rate(a, postId, 5, 'Mine is great')
    expect(res.error).toMatchObject({ code: 'forbidden', reason: 'own_listing' })
    expect((await unrate(a, postId)).error?.reason).toBe('own_listing')
    expect(await db().select().from(listingRatings)).toHaveLength(0)
    expect(await db().select().from(marketActions)).toHaveLength(0)
  })

  it('answers not_found while unlisted and for a post with no listing', async () => {
    const off = await listed(a, { unlisted: true })
    expect((await rate(b, off, 3)).error?.code).toBe('not_found')
    expect((await unrate(b, off)).error?.code).toBe('not_found')
    const plain = await makePost(db(), a.id, { type: 'text', caption: 'hi' })
    expect((await rate(b, plain.id, 3)).error?.code).toBe('not_found')
    expect(await db().select().from(listingRatings)).toHaveLength(0)
  })

  it('refuses bad input: stars out of range, a mention in a review, a long review, unknown keys', async () => {
    const postId = await listed()
    const bodies = [{ stars: 0 }, { stars: 6 }, { stars: 2.5 }, { stars: '4' }, {}, { stars: 4, review: `<@${c.id}> hi` }, { stars: 4, review: 'x'.repeat(1001) }, { stars: 4, extra: 1 }]
    for (const body of bodies) {
      expect((await as(b)('PUT', MARKET_ROUTES.listingRating(postId), body)).status, JSON.stringify(body).slice(0, 40)).toBe(400)
    }
    expect(await db().select().from(listingRatings)).toHaveLength(0)
  })

  it('concurrent ratings by one person make one row whose stars match the totals', async () => {
    const postId = await listed()
    const replies = await Promise.all([1, 2, 3, 4, 5, 3].map((s) => rate(b, postId, s)))
    expect(replies.map((r) => r.status)).toEqual(Array(6).fill(200))
    const rows = await db().select().from(listingRatings).where(eq(listingRatings.postId, postId))
    expect(rows).toHaveLength(1)
    expect(await row(postId)).toMatchObject({ ratingCount: 1, ratingSum: rows[0]!.stars })
  })

  it('removes a rating (once; the repeat changes nothing) and recounts', async () => {
    const postId = await listed()
    await rate(b, postId, 5)
    await rate(c, postId, 3)
    expect((await unrate(b, postId)).data).toEqual({ ratingCount: 1, ratingSum: 3 })
    expect((await unrate(b, postId)).data).toEqual({ ratingCount: 1, ratingSum: 3 })
    expect((await as(b)<ListingWire>('GET', MARKET_ROUTES.listing(postId))).data.viewerRating).toBeUndefined()
  })

  it('a 1x5 listing ranks below a 20-rating listing averaging 4.5 in Top rated, and 2 ratings read "New"', async () => {
    const one = await listed()
    const many = await listed(a, { ratingCount: 20, ratingSum: 90 })
    await rate(b, one, 5)
    const page = (await as(b)<MarketPageWire>('GET', MARKET_ROUTES.market({ sort: 'rated' }))).data
    expect(page.items.map((i) => i.postId)).toEqual([many, one])
    await rate(c, one, 5)
    const { ratingCount, ratingSum } = await row(one)
    expect(ratingDisplay(ratingCount, ratingSum)).toEqual({ kind: 'new', count: 2 })
  })

  it('limits a person to 30 rating writes in 10 minutes (429), logs each write, and the refused one leaves no row', async () => {
    const postId = await listed()
    await db().insert(marketActions).values(Array.from({ length: 29 }, (_, i) => ({ id: `r${i}`, userId: b.id, kind: 'rating', createdAt: new Date() })))
    // Listing writes are a separate limit: they do not count here.
    await db().insert(marketActions).values(Array.from({ length: 10 }, (_, i) => ({ id: `l${i}`, userId: b.id, kind: 'listing', createdAt: new Date() })))
    expect((await rate(b, postId, 4)).status).toBe(200) // the 30th
    const refused = await rate(b, postId, 2)
    expect(refused.status).toBe(429)
    expect(refused.error?.code).toBe('rate_limited')
    expect((await row(postId)).ratingSum).toBe(4)
    expect(await db().select().from(marketActions).where(and(eq(marketActions.userId, b.id), eq(marketActions.kind, 'rating')))).toHaveLength(30)
    expect((await rate(c, postId, 3)).status).toBe(200) // another person is not limited
  })

  it('does not count a rating write older than 10 minutes', async () => {
    const postId = await listed()
    const old = new Date(Date.now() - 11 * 60_000)
    await db().insert(marketActions).values(Array.from({ length: 30 }, (_, i) => ({ id: `o${i}`, userId: b.id, kind: 'rating', createdAt: old })))
    expect((await rate(b, postId, 4)).status).toBe(200)
  })
})

describe('review alerts', () => {
  it('a first rating alerts the author with the stars and the first line of the review', async () => {
    const postId = await listed()
    await rate(b, postId, 4, 'Works well\nSecond line')
    const list = (await alertsOf(a)).filter((n) => n.type === 'listing_reviewed')
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ postId, actorIds: [b.id], stars: 4, quote: 'Works well' })
    expect((await as(a)<{ count: number }>('GET', DATA_ROUTES.unreadCount())).data.count).toBe(1)
  })

  it('a rating with no text still alerts, with the stars and no quote', async () => {
    const postId = await listed()
    await rate(b, postId, 5)
    const [n] = (await alertsOf(a)).filter((x) => x.type === 'listing_reviewed')
    expect(n).toMatchObject({ stars: 5 })
    expect(n!.quote).toBeUndefined()
  })

  it('a stars-only change makes no new alert (the one unread alert shows the new stars)', async () => {
    const postId = await listed()
    await rate(b, postId, 3, 'Decent')
    await rate(b, postId, 5, 'Decent')
    expect(await alertRows(a, 'listing_reviewed')).toHaveLength(1)
    const [n] = (await alertsOf(a)).filter((x) => x.type === 'listing_reviewed')
    expect(n).toMatchObject({ stars: 5, quote: 'Decent' })
  })

  it('new review text leaves exactly one unread alert for that person (the old one is replaced)', async () => {
    const postId = await listed()
    await rate(b, postId, 3, 'First thoughts')
    await rate(b, postId, 3, 'Better thoughts')
    expect(await alertRows(a, 'listing_reviewed')).toHaveLength(1)
    const [n] = (await alertsOf(a)).filter((x) => x.type === 'listing_reviewed')
    expect(n!.quote).toBe('Better thoughts')
  })

  it('an alert the author already read stays; new text then adds one unread', async () => {
    const postId = await listed()
    await rate(b, postId, 3, 'One')
    await as(a)('POST', DATA_ROUTES.notificationsReadAll())
    await rate(b, postId, 3, 'Two')
    const rows = await alertRows(a, 'listing_reviewed')
    expect(rows).toHaveLength(2)
    expect(rows.filter((r) => r.readAt === null)).toHaveLength(1)
  })

  it('removing the review text replaces the unread alert with one that shows the stars and no quote', async () => {
    const postId = await listed()
    await rate(b, postId, 3, 'Gone soon')
    await rate(b, postId, 4)
    expect(await alertRows(a, 'listing_reviewed')).toHaveLength(1)
    const [n] = (await alertsOf(a)).filter((x) => x.type === 'listing_reviewed')
    expect(n).toMatchObject({ stars: 4, actorIds: [b.id] })
    expect(n!.quote).toBeUndefined()
  })

  it('deleting the rating retracts the unread alert and leaves other people alerts', async () => {
    const postId = await listed()
    await rate(b, postId, 3, 'Mine')
    await rate(c, postId, 4, 'Theirs')
    await unrate(b, postId)
    const rows = await alertRows(a, 'listing_reviewed')
    expect(rows).toHaveLength(1)
    expect(rows[0]!.actorIds).toEqual([c.id])
  })

  it('sends none when the author turned listing_reviewed off', async () => {
    const postId = await listed()
    await setPref(a, { listing_reviewed: false })
    await rate(b, postId, 4, 'Quiet')
    expect(await alertRows(a, 'listing_reviewed')).toHaveLength(0)
    expect((await row(postId)).ratingCount).toBe(1)
  })
})

describe('GET listings/:id/ratings', () => {
  it('lists newest first, 20 a page, with the person and the edited mark', async () => {
    const postId = await listed()
    const base = Date.now() - 3_600_000
    const raters = []
    for (let i = 0; i < 25; i++) raters.push(await makeUser(db(), { displayName: `Rater ${i}` }))
    await db().insert(listingRatings).values(
      raters.map((u, i) => ({
        postId,
        userId: u.id,
        stars: (i % 5) + 1,
        review: i % 2 ? `Review ${i}` : null,
        createdAt: new Date(base + i * 1000),
        ...(i === 24 ? { editedAt: new Date(base + 99_000) } : {}),
      })),
    )
    const first = (await as(b)<RatingsPageWire>('GET', MARKET_ROUTES.listingRatings(postId))).data
    expect(first.items).toHaveLength(20)
    expect(first.nextCursor).not.toBeNull()
    expect(first.items[0]).toMatchObject({ postId, user: { id: raters[24]!.id, displayName: 'Rater 24' }, stars: 5, editedAt: expect.any(String) })
    expect(first.items[1]!.review).toBe('Review 23')
    const second = (await as(b)<RatingsPageWire>('GET', MARKET_ROUTES.listingRatings(postId, first.nextCursor!))).data
    expect(second.items).toHaveLength(5)
    expect(second.nextCursor).toBeNull()
    expect(new Set([...first.items, ...second.items].map((i) => i.user.id)).size).toBe(25)
  })

  it('refuses a made-up cursor, hides an unlisted listing from others, and shows it to the author', async () => {
    const postId = await listed()
    expect((await as(b)('GET', MARKET_ROUTES.listingRatings(postId, 'zzz'))).status).toBe(400)
    const off = await listed(a, { unlisted: true })
    expect((await as(b)('GET', MARKET_ROUTES.listingRatings(off))).error?.code).toBe('not_found')
    expect((await as(a)('GET', MARKET_ROUTES.listingRatings(off))).status).toBe(200)
  })
})

describe('admin delete of a review', () => {
  it('lets the admin remove the whole rating, recounts, retracts the alert and announces it', async () => {
    const postId = await listed()
    await rate(b, postId, 5, 'Spam')
    await rate(c, postId, 3)
    quiet()
    const res = await as(admin)('DELETE', MARKET_ROUTES.listingRatingOf(postId, b.id))
    expect(res.status).toBe(204)
    expect(await row(postId)).toMatchObject({ ratingCount: 1, ratingSum: 3 })
    expect(await db().select().from(listingRatings).where(and(eq(listingRatings.postId, postId), eq(listingRatings.userId, b.id)))).toHaveLength(0)
    const rows = await alertRows(a, 'listing_reviewed')
    expect(rows.map((r) => r.actorIds)).toEqual([[c.id]])
    expect(listingEvents()).toEqual([changed(postId)])
  })

  it('refuses a member (forbidden), also the author and the rater', async () => {
    const postId = await listed()
    await rate(b, postId, 5, 'Mine')
    for (const p of [a, b, c]) expect((await as(p)('DELETE', MARKET_ROUTES.listingRatingOf(postId, b.id))).error?.code).toBe('forbidden')
    expect(await db().select().from(listingRatings)).toHaveLength(1)
  })

  it('answers not_found for a rating that is not there, and works while the listing is unlisted', async () => {
    const postId = await listed()
    expect((await as(admin)('DELETE', MARKET_ROUTES.listingRatingOf(postId, c.id))).error?.code).toBe('not_found')
    await rate(b, postId, 2)
    await as(a)('DELETE', MARKET_ROUTES.postListing(postId))
    expect((await as(admin)('DELETE', MARKET_ROUTES.listingRatingOf(postId, b.id))).status).toBe(204)
  })
})

describe('use', () => {
  it('records the first use of each person once and counts distinct people (feed then page, copy twice)', async () => {
    const postId = await listed()
    expect((await use(b, postId, 'copy')).status).toBe(204)
    expect((await use(b, postId, 'copy')).status).toBe(204)
    expect((await use(b, postId, 'github')).status).toBe(204)
    expect((await row(postId)).usedCount).toBe(1)
    const [stored] = await db().select().from(listingUses).where(eq(listingUses.postId, postId))
    expect(stored).toMatchObject({ userId: b.id, via: 'copy' }) // the first one stays
    expect((await use(c, postId, 'template')).status).toBe(204)
    expect((await row(postId)).usedCount).toBe(2)
    expect(await db().select().from(listingUses).where(eq(listingUses.postId, postId))).toHaveLength(2)
  })

  it('concurrent first uses by one person count once', async () => {
    const postId = await listed()
    const replies = await Promise.all(Array.from({ length: 8 }, () => use(b, postId)))
    expect(replies.map((r) => r.status)).toEqual(Array(8).fill(204))
    expect(await db().select().from(listingUses).where(eq(listingUses.postId, postId))).toHaveLength(1)
    expect((await row(postId)).usedCount).toBe(1)
  })

  it('concurrent first uses by several people count each one', async () => {
    const postId = await listed()
    await Promise.all([b, c, admin, b, c].map((p) => use(p, postId)))
    expect((await row(postId)).usedCount).toBe(3)
  })

  it('answers 204 and records nothing for the author and for an unlisted listing', async () => {
    const postId = await listed()
    expect((await use(a, postId)).status).toBe(204)
    const off = await listed(a, { unlisted: true })
    expect((await use(b, off)).status).toBe(204)
    expect(await db().select().from(listingUses)).toHaveLength(0)
    expect((await row(postId)).usedCount).toBe(0)
    expect((await row(off)).usedCount).toBe(0)
  })

  it('answers not_found for a post that is no listing, and for no post', async () => {
    const plain = await makePost(db(), a.id, { type: 'text', caption: 'hi' })
    expect((await use(b, plain.id)).error?.code).toBe('not_found')
    expect((await use(b, 'nope')).error?.code).toBe('not_found')
  })

  it('a use that races a post delete never answers 500 (204, or not_found when the delete won)', async () => {
    for (let i = 0; i < 6; i++) {
      const postId = await listed()
      const [used, deleted] = await Promise.all([use(b, postId), as(a)('DELETE', DATA_ROUTES.post(postId))])
      expect([204, 404], `use ${used.status}`).toContain(used.status)
      expect(deleted.status).toBe(204)
      expect(await db().select().from(listingUses).where(eq(listingUses.postId, postId))).toHaveLength(0)
    }
  })

  it('refuses a bad body (400)', async () => {
    const postId = await listed()
    for (const body of [undefined, {}, { via: 'paste' }, { via: 'copy', extra: 1 }]) {
      expect((await as(b)('POST', MARKET_ROUTES.listingUse(postId), body)).status).toBe(400)
    }
    expect(await db().select().from(listingUses)).toHaveLength(0)
  })

  it('limits a person to 60 uses a minute: the 61st is 429 and records nothing', async () => {
    const first = await listed()
    const second = await listed()
    for (let i = 0; i < 60; i++) expect((await use(b, first)).status).toBe(204)
    const refused = await use(b, second)
    expect(refused.status).toBe(429)
    expect(refused.error?.code).toBe('rate_limited')
    expect(await db().select().from(listingUses).where(eq(listingUses.postId, second))).toHaveLength(0)
    expect((await row(second)).usedCount).toBe(0)
    expect((await use(c, second)).status).toBe(204) // another person is not limited
  })
})

describe('live events', () => {
  it('a save sends listing.changed (no person in it) to everyone but the actor, and alert.changed to the author only', async () => {
    const postId = await listed()
    quiet()
    await save(b, postId)
    expect(rec.events).toEqual([changed(postId), { t: 'alert.changed', unread: 1 }])
    expect(rec.calls.map((x) => (x.op === 'publish' ? x.recipientId : 'x'))).toEqual([b.id, a.id]) // b is skipped, a is the alert recipient
    expect(JSON.stringify(rec.events)).not.toContain(b.id)
  })

  it('every listing.changed names the person to skip: the saver, rater, user, lister and the admin', async () => {
    const postId = await listed()
    quiet()
    await save(b, postId)
    await rate(c, postId, 4)
    await use(admin, postId)
    await as(a)('DELETE', MARKET_ROUTES.postListing(postId))
    expect(skipped()).toEqual([b.id, c.id, admin.id, a.id])
    quiet()
    await rate(b, postId, 2) // unlisted now: refused
    await as(admin)('DELETE', MARKET_ROUTES.listingRatingOf(postId, c.id))
    expect(skipped()).toEqual([admin.id])
  })

  it('a repeated save, an unsave of nothing and an unchanged rating publish nothing', async () => {
    const postId = await listed()
    await save(b, postId)
    await rate(b, postId, 4, 'Same')
    quiet()
    await save(b, postId)
    await unsave(c, postId)
    await rate(b, postId, 4, 'Same')
    await unrate(c, postId)
    expect(rec.events).toEqual([])
  })

  it('an unsave, a rating, a changed rating and a rating delete each send listing.changed', async () => {
    const postId = await listed()
    await save(b, postId)
    quiet()
    await unsave(b, postId)
    expect(listingEvents()).toEqual([changed(postId)])
    quiet()
    await rate(b, postId, 3)
    expect(listingEvents()).toEqual([changed(postId)])
    quiet()
    await rate(b, postId, 5)
    expect(listingEvents()).toEqual([changed(postId)])
    quiet()
    await unrate(b, postId)
    expect(listingEvents()).toEqual([changed(postId)])
  })

  it('a new use sends listing.changed; a repeat, the author and an unlisted listing send nothing', async () => {
    const postId = await listed()
    const off = await listed(a, { unlisted: true })
    quiet()
    await use(b, postId)
    expect(rec.events).toEqual([changed(postId)])
    quiet()
    await use(b, postId)
    await use(a, postId)
    await use(b, off)
    expect(rec.events).toEqual([])
  })

  it('a listing put and a removal send listing.changed; removing twice announces once', async () => {
    const post = await makeCodePost(db(), a.id)
    const input: ListingInput = { title: 'Helper', category: 'code_snippets', tags: [] }
    quiet()
    expect((await as(a)('PUT', MARKET_ROUTES.postListing(post.id), input)).status).toBe(200)
    expect(rec.events).toEqual([changed(post.id)])
    quiet()
    expect((await as(a)('DELETE', MARKET_ROUTES.postListing(post.id))).status).toBe(204)
    expect(rec.events).toEqual([changed(post.id)])
    quiet()
    expect((await as(a)('DELETE', MARKET_ROUTES.postListing(post.id))).status).toBe(204)
    expect(rec.events).toEqual([])
  })

  it('a refused request publishes nothing (the author saving, a bad rating)', async () => {
    const postId = await listed()
    quiet()
    await save(a, postId)
    await rate(a, postId, 5)
    await rate(b, postId, 9)
    expect(rec.events).toEqual([])
  })

  it('a save that rolls back publishes nothing and leaves no row, count or alert', async () => {
    const postId = await listed()
    await db().execute(sql`create function pp_boom() returns trigger language plpgsql as $$ begin raise exception 'boom'; end $$`)
    await db().execute(sql`create trigger pp_boom_trg before insert on notifications for each row execute function pp_boom()`)
    try {
      quiet()
      const res = await save(b, postId)
      expect(res.status).toBeGreaterThanOrEqual(500)
      expect(rec.events).toEqual([])
      expect(await db().select().from(listingSaves)).toHaveLength(0)
      expect((await row(postId)).saveCount).toBe(0)
    } finally {
      await db().execute(sql`drop trigger pp_boom_trg on notifications`)
      await db().execute(sql`drop function pp_boom()`)
    }
  })
})

describe('post delete', () => {
  it('removes the saves, ratings, uses and the market alerts with the post', async () => {
    const postId = await listed()
    await save(b, postId)
    await rate(c, postId, 4, 'Good')
    await use(b, postId)
    expect(await db().select().from(notifications)).not.toHaveLength(0)
    expect((await as(a)('DELETE', DATA_ROUTES.post(postId))).status).toBe(204)
    expect(await db().select().from(posts)).toHaveLength(0)
    for (const t of [listingSaves, listingRatings, listingUses, listings]) expect(await db().select().from(t)).toHaveLength(0)
    expect(await db().select().from(notifications)).toHaveLength(0)
  })
})
