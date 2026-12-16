// The HTTP edge of the market reads (PLAN MK.7): sign-in, query validation and the wire envelope. The search itself is tested in
// repos/market.db.test.ts.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { MARKET_ROUTES, type MarketPageWire, type TagSuggestion } from '../../../shared/market-api.ts'
import { clearContent, client, signUpCast, type Person } from '../../_test/cast.ts'
import { createTestDb } from '../../_test/db.ts'
import { makeListing, makePost } from '../../_test/factories.ts'
import { createTestApp, type TestApp } from '../../_test/request.ts'

type Handle = Awaited<ReturnType<typeof createTestDb>>
let handle: Handle
let app: TestApp
let a: Person, b: Person
let as: (p: Person) => ReturnType<typeof client>

beforeAll(async () => {
  handle = await createTestDb()
  app = createTestApp(handle.db)
  ;[a, b] = (await signUpCast(app, ['Owner Admin', 'Ben Reader'])) as [Person, Person]
  as = (p) => client(app, p.cookie)
})
afterAll(async () => {
  await handle.drop()
})
beforeEach(async () => {
  await clearContent(handle.db)
})

async function listed(title: string, tags: string[] = []) {
  const post = await makePost(handle.db, a.id, { type: 'prompt', prompt: 'Say hello' })
  await makeListing(handle.db, post.id, { title, tags })
  return post.id
}

describe('market routes', () => {
  it('need a session', async () => {
    for (const path of [MARKET_ROUTES.market(), MARKET_ROUTES.marketTags('re'), MARKET_ROUTES.marketPopular()]) {
      expect((await client(app)('GET', path)).status).toBe(401)
    }
  })

  it('GET market answers a page, and a whitespace q is no search', async () => {
    const id = await listed('Hello world', ['hello'])
    const res = await as(b)<MarketPageWire>('GET', MARKET_ROUTES.market({ tab: 'all' }))
    expect(res.status).toBe(200)
    expect(res.data.nextCursor).toBeNull()
    expect(res.data.items.map((c) => c.postId)).toEqual([id])
    const blank = await as(b)<MarketPageWire>('GET', '/api/data/market?q=%20%20%20')
    expect(blank.data.items).toHaveLength(1)
    const miss = await as(b)<MarketPageWire>('GET', MARKET_ROUTES.market({ q: 'nothing like it' }))
    expect(miss.data.items).toEqual([])
  })

  it('GET market refuses a 101-character q, a bad sort, tab, category, tag or cursor, and unknown keys', async () => {
    for (const path of [
      MARKET_ROUTES.market({ q: 'x'.repeat(101) }),
      '/api/data/market?sort=popular',
      '/api/data/market?tab=everyone',
      '/api/data/market?category=toys',
      '/api/data/market?tag=C%23',
      '/api/data/market?foo=1',
      '/api/data/market?cursor=nonsense',
    ]) {
      const res = await as(b)('GET', path)
      expect(res.status, path).toBe(400)
    }
    expect((await as(b)('GET', MARKET_ROUTES.market({ q: 'x'.repeat(100) }))).status).toBe(200)
  })

  it('refuses a control character (U+0000 would be a Postgres error) in q and in the tag prefix with 400', async () => {
    for (const path of [
      '/api/data/market?q=a%00b',
      '/api/data/market?q=%01',
      '/api/data/market/tags?prefix=a%00',
      '/api/data/market/tags?prefix=%1F',
    ]) {
      const res = await as(b)(`GET`, path)
      expect(res.status, path).toBe(400)
      expect(res.error?.code, path).toBe('invalid_input')
    }
  })

  it('GET market reads a tag in any case as the same tag, and an empty filter as none', async () => {
    await listed('Tagged', ['react'])
    await listed('Plain')
    expect((await as(b)<MarketPageWire>('GET', '/api/data/market?tag=React')).data.items.map((c) => c.listing.title)).toEqual(['Tagged'])
    expect((await as(b)<MarketPageWire>('GET', '/api/data/market?tag=&category=&q=')).data.items).toHaveLength(2)
  })

  it('GET market/tags and market/popular answer the wire shapes', async () => {
    await listed('One', ['react', 'redux'])
    await listed('Two', ['react'])
    const tags = await as(b)<TagSuggestion[]>('GET', MARKET_ROUTES.marketTags('re'))
    expect(tags.data).toEqual([
      { tag: 'react', count: 2 },
      { tag: 'redux', count: 1 },
    ])
    expect((await as(b)<TagSuggestion[]>('GET', MARKET_ROUTES.marketTags())).data).toHaveLength(2)
    const popular = await as(b)<MarketPageWire['items']>('GET', MARKET_ROUTES.marketPopular())
    expect(popular.data.map((c) => c.listing.title)).toEqual(['Two', 'One'])
    expect((await as(b)('GET', '/api/data/market/tags?prefix=a&x=1')).status).toBe(400)
  })

  it('GET market/popular is an empty list when there are no listings', async () => {
    expect((await as(b)('GET', MARKET_ROUTES.marketPopular())).data).toEqual([])
  })
})
