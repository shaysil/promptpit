// The market's reads (PLAN MK.7, MK-spec §5 and §6): search, sorts, tabs, tag suggestions and "Popular". The repository is called
// directly with the handle from `createTestDb()`; the HTTP edge (auth, query validation) is in routes/market.db.test.ts.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { DataError } from '../../../shared/domain/errors.ts'
import type { User } from '../../../shared/domain/types.ts'
import type { MarketQuery } from '../../../shared/market-api.ts'
import { MARKET, marketSearchText, type ListingCategory } from '../../../shared/rules/market.ts'
import type { SessionUser } from '../../_auth/session.ts'
import { listingRatings, listingSaves } from '../../_db/schema.ts'
import { createTestDb, resetTestDb } from '../../_test/db.ts'
import { makeCodePost, makeListing, makePost, makeUser } from '../../_test/factories.ts'
import { createMarketServer, marketSearchQuery } from './market.ts'

type Handle = Awaited<ReturnType<typeof createTestDb>>
let handle: Handle
let author: User
let reader: User
let me: SessionUser
const NOW = new Date('2026-12-16T12:00:00.000Z')
const DAY = 24 * 60 * 60 * 1000
let clock = 0

beforeAll(async () => {
  handle = await createTestDb()
})
afterAll(async () => {
  await handle.drop()
})
beforeEach(async () => {
  await resetTestDb(handle)
  clock = 0
  author = await makeUser(handle.db, { handle: 'ava', displayName: 'Ava Author' })
  reader = await makeUser(handle.db, { handle: 'ben', displayName: 'Ben Reader' })
  me = { userId: reader.id, email: 'ben@x.io', role: 'member' }
})

const market = () => createMarketServer(handle.db, { now: () => NOW })
const q = (over: Partial<MarketQuery> = {}): MarketQuery => ({ tab: 'all', ...over })

interface Spec {
  title: string
  tags?: string[]
  notes?: string
  prompt?: string
  code?: string
  caption?: string
  category?: ListingCategory
  listedAt?: Date
  unlisted?: boolean
  by?: User
  saveCount?: number
  usedCount?: number
  ratingCount?: number
  ratingSum?: number
  searchText?: string
}

/** A prompt (or code) post with its listing. `listedAt` goes up by a minute for each call, so the newest is the last made. */
async function list(spec: Spec) {
  const by = spec.by ?? author
  const post = spec.code !== undefined
    ? await makeCodePost(handle.db, by.id, { type: 'code', code: spec.code, ...(spec.caption ? { caption: spec.caption } : {}) })
    : await makePost(handle.db, by.id, { type: 'prompt', prompt: spec.prompt ?? 'Say hello', ...(spec.caption ? { caption: spec.caption } : {}) })
  clock += 1
  const listedAt = spec.listedAt ?? new Date(NOW.getTime() - 100 * DAY + clock * 60_000)
  const tags = spec.tags ?? []
  await makeListing(handle.db, post.id, {
    title: spec.title,
    tags,
    category: spec.category ?? 'prompts',
    ...(spec.notes ? { notes: spec.notes } : {}),
    listedAt,
    ...(spec.unlisted ? { unlistedAt: listedAt } : {}),
    saveCount: spec.saveCount ?? 0,
    usedCount: spec.usedCount ?? 0,
    ratingCount: spec.ratingCount ?? 0,
    ratingSum: spec.ratingSum ?? 0,
    searchText:
      spec.searchText ??
      marketSearchText({
        title: spec.title,
        tags,
        ...(spec.notes ? { notes: spec.notes } : {}),
        ...(spec.caption ? { caption: spec.caption } : {}),
        ...(spec.code === undefined ? { prompt: spec.prompt ?? 'Say hello' } : { code: spec.code }),
      }),
  })
  return post.id
}

const titlesOf = async (query: MarketQuery) => (await market().search(me, query)).items.map((c) => c.listing.title)
const save = (postId: string, by: User, at: Date) => handle.db.insert(listingSaves).values({ postId, userId: by.id, createdAt: at })

describe('GET market: search', () => {
  it('finds a Hebrew tag, and Hebrew with or without niqqud, both ways', async () => {
    await list({ title: 'Prompt helper', tags: ['תבנית'] })
    await list({ title: 'שָׁלוֹם עולם' }) // stored with niqqud
    await list({ title: 'Unrelated' })
    expect(await titlesOf(q({ q: 'תבנית' }))).toEqual(['Prompt helper'])
    expect(await titlesOf(q({ q: 'שלום' }))).toEqual(['שָׁלוֹם עולם'])
    expect(await titlesOf(q({ q: 'שָׁלוֹם' }))).toEqual(['שָׁלוֹם עולם'])
  })

  it('finds English in any case', async () => {
    await list({ title: 'React Hooks Cheatsheet' })
    await list({ title: 'Python' })
    expect(await titlesOf(q({ q: 'REACT hooks' }))).toEqual(['React Hooks Cheatsheet'])
    expect(await titlesOf(q({ q: 'react' }))).toEqual(['React Hooks Cheatsheet'])
  })

  it('finds a word that is only in the code or the prompt body', async () => {
    await list({ title: 'Debounce', code: 'export function frobnicate() {}' })
    await list({ title: 'Writer', prompt: 'Please zymurgy the draft' })
    await list({ title: 'Other' })
    expect(await titlesOf(q({ q: 'frobnicate' }))).toEqual(['Debounce'])
    expect(await titlesOf(q({ q: 'ZYMURGY' }))).toEqual(['Writer'])
  })

  it('finds a word in the notes and the caption', async () => {
    await list({ title: 'A', notes: 'Works with claude sonnet' })
    await list({ title: 'B', caption: 'my quokka helper' })
    expect(await titlesOf(q({ q: 'sonnet' }))).toEqual(['A'])
    expect(await titlesOf(q({ q: 'quokka' }))).toEqual(['B'])
  })

  it('ranks a title match before a tag match before a body match, then newest first', async () => {
    await list({ title: 'Body one', prompt: 'about widgets here' })
    await list({ title: 'Tag one', tags: ['widgets'] })
    await list({ title: 'widgets in title' })
    await list({ title: 'Body two', prompt: 'more widgets' })
    await list({ title: 'Tag two', tags: ['my-widgets'] })
    await list({ title: 'Widgets again' })
    expect(await titlesOf(q({ q: 'widgets' }))).toEqual([
      'Widgets again', // title, newest first
      'widgets in title',
      'Tag two', // tag contains, newest first
      'Tag one',
      'Body two', // the rest, newest first
      'Body one',
    ])
  })

  it('treats %, _ and \\ as literal text', async () => {
    await list({ title: 'Save 50% now' })
    await list({ title: 'snake_case rules' })
    await list({ title: 'path\\to\\file' })
    await list({ title: 'Plain title with words' })
    expect(await titlesOf(q({ q: '%' }))).toEqual(['Save 50% now'])
    expect(await titlesOf(q({ q: '_' }))).toEqual(['snake_case rules'])
    expect(await titlesOf(q({ q: '\\' }))).toEqual(['path\\to\\file'])
    expect(await titlesOf(q({ q: 'e_c' }))).toEqual(['snake_case rules']) // not "any char"
    expect(await titlesOf(q({ q: '50%' }))).toEqual(['Save 50% now'])
  })

  it.runIf(MARKET.fuzzy)('finds a title with a small typo through word_similarity when MARKET.fuzzy is on', async () => {
    await list({ title: 'Prompt engineering guide' })
    await list({ title: 'Something else entirely' })
    expect(await titlesOf(q({ q: 'promt engneering' }))).toEqual(['Prompt engineering guide'])
    // Too short to be fuzzy: two letters match only as text.
    expect(await titlesOf(q({ q: 'zz' }))).toEqual([])
  })

  it.runIf(!MARKET.fuzzy)('finds no typo when MARKET.fuzzy is off (ILIKE only)', async () => {
    await list({ title: 'Prompt engineering guide' })
    expect(await titlesOf(q({ q: 'promt engneering' }))).toEqual([])
  })

  it.runIf(MARKET.fuzzy)('a title only close to the term ranks after a literal title and a tag match', async () => {
    await list({ title: 'api guide' }) // literal title, oldest
    await list({ title: 'Other', tags: ['api'] }) // literal tag
    await list({ title: 'App builder' }) // fuzzy only, newest
    expect(await titlesOf(q({ q: 'api' }))).toEqual(['api guide', 'Other', 'App builder'])
  })

  it('a term with spaces finds the tag with dashes', async () => {
    await list({ title: 'A', tags: ['next-js'] })
    await list({ title: 'B' })
    expect(await titlesOf(q({ q: 'next js' }))).toEqual(['A'])
    expect(await titlesOf(q({ q: 'Next  JS' }))).toEqual(['A'])
  })

  it('a query of only combining marks is no search', async () => {
    await list({ title: 'One' })
    expect(await titlesOf(q({ q: 'ְַ' }))).toEqual(['One'])
  })

  it('filters by category and by tag', async () => {
    await list({ title: 'A', category: 'prompts', tags: ['react', 'ui'] })
    await list({ title: 'B', category: 'scripts_tools', tags: ['react'] })
    await list({ title: 'C', category: 'scripts_tools', tags: ['bash'] })
    expect(await titlesOf(q({ category: 'scripts_tools' }))).toEqual(['C', 'B'])
    expect(await titlesOf(q({ tag: 'react' }))).toEqual(['B', 'A'])
    expect(await titlesOf(q({ tag: 'react', category: 'scripts_tools' }))).toEqual(['B'])
    expect(await titlesOf(q({ tag: 're' }))).toEqual([]) // a whole tag, not a prefix
  })
})

describe('GET market: sorts', () => {
  it('no sort and no q is newest first (listed_at, then post_id, both descending)', async () => {
    const same = new Date(NOW.getTime() - 5 * DAY)
    const a = await list({ title: 'A', listedAt: same })
    const b = await list({ title: 'B', listedAt: same })
    await list({ title: 'Old', listedAt: new Date(same.getTime() - DAY) })
    await list({ title: 'New', listedAt: new Date(same.getTime() + DAY) })
    const tied = [
      { id: a, title: 'A' },
      { id: b, title: 'B' },
    ]
      .sort((x, y) => (x.id < y.id ? 1 : -1))
      .map((x) => x.title)
    expect(await titlesOf(q())).toEqual(['New', ...tied, 'Old'])
    expect(await titlesOf(q({ sort: 'newest' }))).toEqual(['New', ...tied, 'Old'])
  })

  it('saved, used and rated each tie-break newest first', async () => {
    await list({ title: 'old-high', saveCount: 5, usedCount: 5, ratingCount: 20, ratingSum: 90 })
    await list({ title: 'mid', saveCount: 2, usedCount: 2, ratingCount: 3, ratingSum: 12 })
    await list({ title: 'new-high', saveCount: 5, usedCount: 5, ratingCount: 20, ratingSum: 90 })
    await list({ title: 'none' })
    expect(await titlesOf(q({ sort: 'saved' }))).toEqual(['new-high', 'old-high', 'mid', 'none'])
    expect(await titlesOf(q({ sort: 'used' }))).toEqual(['new-high', 'old-high', 'mid', 'none'])
    expect(await titlesOf(q({ sort: 'rated' }))).toEqual(['new-high', 'old-high', 'mid', 'none'])
  })

  it('rated uses the Bayesian score: one 5-star rating ranks below twenty averaging 4.5', async () => {
    await list({ title: 'one-five', ratingCount: 1, ratingSum: 5 })
    await list({ title: 'twenty', ratingCount: 20, ratingSum: 90 })
    await list({ title: 'low', ratingCount: 3, ratingSum: 6 })
    expect(await titlesOf(q({ sort: 'rated' }))).toEqual(['twenty', 'one-five', 'low'])
  })

  it('an explicit sort overrides the relevance order while q is set', async () => {
    await list({ title: 'widgets title', saveCount: 0 })
    await list({ title: 'Body', prompt: 'widgets inside', saveCount: 9 })
    expect(await titlesOf(q({ q: 'widgets' }))).toEqual(['widgets title', 'Body'])
    expect(await titlesOf(q({ q: 'widgets', sort: 'saved' }))).toEqual(['Body', 'widgets title'])
  })
})

describe('GET market: tabs and visibility', () => {
  it('all shows listed ones only; unlisted show only in mine', async () => {
    await list({ title: 'Listed' })
    await list({ title: 'Hidden', unlisted: true })
    await list({ title: 'Mine listed', by: reader })
    await list({ title: 'Mine hidden', by: reader, unlisted: true })
    expect(await titlesOf(q())).toEqual(['Mine listed', 'Listed'])
    expect(await titlesOf(q({ tab: 'mine' }))).toEqual(['Mine hidden', 'Mine listed'])
    expect((await market().search(me, q({ tab: 'mine' }))).items.map((c) => c.listing.listed)).toEqual([false, true])
    // The author sees the unlisted one in their own tab and nobody else's.
    const mineAuthor = await market().search({ ...me, userId: author.id }, q({ tab: 'mine' }))
    expect(mineAuthor.items.map((c) => c.listing.title)).toEqual(['Hidden', 'Listed'])
  })

  it('saved shows listed listings the viewer saved, never an unlisted one', async () => {
    const a = await list({ title: 'Saved listed' })
    const b = await list({ title: 'Saved but unlisted', unlisted: true })
    await list({ title: 'Not saved' })
    const c = await list({ title: 'Saved by someone else' })
    await save(a, reader, NOW)
    await save(b, reader, NOW)
    await save(c, author, NOW)
    expect(await titlesOf(q({ tab: 'saved' }))).toEqual(['Saved listed'])
    expect(await titlesOf(q({ tab: 'saved', q: 'listed' }))).toEqual(['Saved listed'])
  })

  it('search applies inside mine and an unlisted one is searchable there only', async () => {
    await list({ title: 'secret widget', by: reader, unlisted: true })
    expect(await titlesOf(q({ q: 'secret' }))).toEqual([])
    expect(await titlesOf(q({ tab: 'mine', q: 'secret' }))).toEqual(['secret widget'])
  })
})

describe('GET market: the card', () => {
  it('carries the listing, the viewer state, the author, the preview and the repo', async () => {
    const codeId = await list({ title: 'Code card', code: '\n\nline1\n  line2\nline3\nline4', tags: ['ts'], category: 'code_snippets' })
    const promptId = await makePost(handle.db, author.id, {
      type: 'prompt',
      prompt: 'Be brief',
      repo: { owner: 'octo', name: 'cat', url: 'https://github.com/octo/cat' },
    })
    await makeListing(handle.db, promptId.id, { title: 'Prompt card', listedAt: new Date(NOW.getTime() - DAY) })
    await save(codeId, reader, NOW)
    await handle.db.insert(listingRatings).values({ postId: codeId, userId: reader.id, stars: 4, review: 'Nice' })

    const { items, nextCursor } = await market().search(me, q({ sort: 'newest' }))
    expect(nextCursor).toBeNull()
    const [promptCard, codeCard] = items
    expect(codeCard).toMatchObject({
      postId: codeId,
      type: 'code',
      preview: 'line1\n  line2\nline3',
      author: { id: author.id, handle: 'ava', displayName: 'Ava Author' },
      listing: {
        postId: codeId,
        title: 'Code card',
        category: 'code_snippets',
        tags: ['ts'],
        listed: true,
        viewerSaved: true,
        viewerRating: { stars: 4, review: 'Nice' },
      },
    })
    expect(codeCard!.repo).toBeUndefined()
    expect(promptCard).toMatchObject({
      type: 'prompt',
      preview: 'Be brief',
      repo: { owner: 'octo', name: 'cat' },
      listing: { viewerSaved: false },
    })
    expect(promptCard!.listing.viewerRating).toBeUndefined()
    // Server-only columns never reach the wire.
    expect(JSON.stringify(items)).not.toContain('searchText')
    expect(JSON.stringify(items)).not.toContain('titleKey')
    expect(JSON.stringify(items)).not.toContain('bayes')
  })

  it('a link post with a repo carries the repo and no preview', async () => {
    const post = await makePost(handle.db, author.id, {
      type: 'link',
      url: 'https://github.com/octo/cat',
      repo: { owner: 'octo', name: 'cat', url: 'https://github.com/octo/cat' },
    })
    await makeListing(handle.db, post.id, { title: 'A repo', category: 'templates', isTemplate: true })
    const [card] = (await market().search(me, q())).items
    expect(card).toMatchObject({ type: 'link', repo: { owner: 'octo', name: 'cat' }, listing: { isTemplate: true } })
    expect(card!.preview).toBeUndefined()
  })
})

describe('GET market: pages', () => {
  it('serves 10 a page through an opaque cursor, each listing once, then null', async () => {
    for (let i = 0; i < 25; i++) await list({ title: `L${String(i).padStart(2, '0')}` })
    const first = await market().search(me, q())
    expect(first.items).toHaveLength(10)
    expect(first.nextCursor).toEqual(expect.any(String))
    const second = await market().search(me, q({ cursor: first.nextCursor! }))
    expect(second.items).toHaveLength(10)
    const third = await market().search(me, q({ cursor: second.nextCursor! }))
    expect(third.items).toHaveLength(5)
    expect(third.nextCursor).toBeNull()
    const all = [...first.items, ...second.items, ...third.items].map((c) => c.postId)
    expect(new Set(all).size).toBe(25)
    expect(first.items[0]!.listing.title).toBe('L24')
  })

  it('exactly 10 listings is one page with no cursor', async () => {
    for (let i = 0; i < 10; i++) await list({ title: `L${i}` })
    expect((await market().search(me, q())).nextCursor).toBeNull()
  })

  it('refuses a cursor it did not make as invalid', async () => {
    for (const cursor of ['x', '!!!', Buffer.from('o:-1').toString('base64url'), Buffer.from('o:abc').toString('base64url')]) {
      await expect(market().search(me, q({ cursor }))).rejects.toMatchObject({ code: 'invalid' })
    }
    await expect(market().search(me, q({ cursor: 'x' }))).rejects.toBeInstanceOf(DataError)
  })

  it('a cursor past the end is an empty last page', async () => {
    await list({ title: 'Only' })
    const page = await market().search(me, q({ cursor: Buffer.from('o:50').toString('base64url') }))
    expect(page).toEqual({ items: [], nextCursor: null })
  })
})

describe('GET market/tags', () => {
  it('suggests listed tags by prefix: count desc, then tag, at most 8', async () => {
    await list({ title: 'a', tags: ['react', 'redux', 'rust'] })
    await list({ title: 'b', tags: ['react', 'redux'] })
    await list({ title: 'c', tags: ['react'] })
    await list({ title: 'hidden', tags: ['reactive', 'react'], unlisted: true })
    await list({ title: 'd', tags: ['bash'] })
    expect(await market().tags('re')).toEqual([
      { tag: 'react', count: 3 },
      { tag: 'redux', count: 2 },
    ])
    expect(await market().tags('R')).toEqual([
      { tag: 'react', count: 3 },
      { tag: 'redux', count: 2 },
      { tag: 'rust', count: 1 },
    ])
    expect(await market().tags('reactive')).toEqual([])
  })

  it('breaks equal counts by tag and caps at 8; an empty prefix gives the most used', async () => {
    const names = ['t9', 't8', 't7', 't6', 't5', 't4', 't3', 't2', 't1']
    await list({ title: 'x', tags: names.slice(0, 5) })
    await list({ title: 'y', tags: names.slice(4) })
    const got = await market().tags('')
    expect(got).toHaveLength(8)
    expect(got[0]).toEqual({ tag: 't5', count: 2 })
    expect(got.slice(1).map((t) => t.tag)).toEqual(['t1', 't2', 't3', 't4', 't6', 't7', 't8'])
  })

  it('matches Hebrew tags, with or without niqqud in the prefix', async () => {
    await list({ title: 'a', tags: ['שלום-עולם'] })
    expect(await market().tags('של')).toEqual([{ tag: 'שלום-עולם', count: 1 }])
    expect(await market().tags('שָׁלוֹ')).toEqual([{ tag: 'שלום-עולם', count: 1 }])
  })

  it('reads % and _ in the prefix as text, and a space as the tag dash', async () => {
    await list({ title: 'a', tags: ['next-js', 'node'] })
    expect(await market().tags('%')).toEqual([])
    expect(await market().tags('n_')).toEqual([])
    expect(await market().tags('next j')).toEqual([{ tag: 'next-js', count: 1 }])
  })
})

describe('GET market/popular', () => {
  it('is empty when there are no listings, or only unlisted ones', async () => {
    expect(await market().popular(me)).toEqual([])
    await list({ title: 'Hidden', unlisted: true })
    expect(await market().popular(me)).toEqual([])
  })

  it('ranks by saves made in the last 30 days; exactly 30 days ago counts, 1 ms earlier does not', async () => {
    const edge = await list({ title: 'edge' }) // 1 save at exactly now - 30 d
    const stale = await list({ title: 'stale' }) // 1 save 1 ms older
    const busy = await list({ title: 'busy' }) // 2 saves
    const people = [reader, await makeUser(handle.db), await makeUser(handle.db)]
    await save(edge, people[0]!, new Date(NOW.getTime() - 30 * DAY))
    await save(stale, people[0]!, new Date(NOW.getTime() - 30 * DAY - 1))
    await save(busy, people[0]!, new Date(NOW.getTime() - DAY))
    await save(busy, people[1]!, new Date(NOW.getTime() - 2 * DAY))
    const got = (await market().popular(me)).map((c) => c.listing.title)
    // `stale` was listed after `edge`: were its save inside the window it would tie and win, so the order shows the 1 ms.
    expect(got).toEqual(['busy', 'edge', 'stale'])
  })

  it('equal recent counts go to the newest listing; the old save count is not used', async () => {
    const older = await list({ title: 'older', saveCount: 50 })
    const newer = await list({ title: 'newer', saveCount: 0 })
    await save(older, reader, new Date(NOW.getTime() - DAY))
    await save(newer, reader, new Date(NOW.getTime() - DAY))
    expect((await market().popular(me)).map((c) => c.listing.title)).toEqual(['newer', 'older'])
  })

  it('is filled with listings with no recent save, newest first, and holds at most 3', async () => {
    const hot = await list({ title: 'hot' })
    await list({ title: 'z1' })
    await list({ title: 'z2' })
    await list({ title: 'z3' })
    await list({ title: 'hidden', unlisted: true })
    await save(hot, reader, new Date(NOW.getTime() - DAY))
    expect((await market().popular(me)).map((c) => c.listing.title)).toEqual(['hot', 'z3', 'z2'])
  })

  it('cards carry the viewer state', async () => {
    const id = await list({ title: 'one' })
    await save(id, reader, NOW)
    const [card] = await market().popular(me)
    expect(card).toMatchObject({ postId: id, listing: { viewerSaved: true, listed: true }, author: { id: author.id } })
  })
})

describe('query plan', () => {
  it('searches 300 listings in under 50 ms (EXPLAIN ANALYZE, recorded)', async () => {
    const authors = [author, reader]
    for (let i = 0; i < 300; i++) {
      await list({
        title: `Listing number ${i} about ${['react', 'python', 'prompts', 'bash'][i % 4]}`,
        tags: [['react', 'python', 'prompts', 'bash'][i % 4]!, `t${i % 20}`],
        notes: 'Some usage notes for this listing',
        prompt: 'A moderately long prompt body '.repeat(10),
        by: authors[i % 2]!,
        saveCount: i % 7,
      })
    }
    await handle.db.$client.query('analyze listings')
    const times: number[] = []
    for (const query of [q({ q: 'react' }), q({ q: 'react', sort: 'saved' }), q(), q({ sort: 'rated' }), q({ tab: 'saved' })]) {
      const { sql, params } = marketSearchQuery(handle.db, me, query).toSQL()
      const { rows } = await handle.db.$client.query<{ 'QUERY PLAN': { 'Execution Time': number; 'Planning Time': number }[] }>(
        `explain (analyze, format json) ${sql}`,
        params as unknown[],
      )
      const plan = rows[0]!['QUERY PLAN'][0]!
      times.push(plan['Execution Time'] + plan['Planning Time'])
    }
    console.info(`[MK.7] EXPLAIN ANALYZE on 300 listings, plan + execution ms: ${times.map((t) => t.toFixed(2)).join(', ')}`)
    for (const t of times) expect(t).toBeLessThan(50)
  })
})
