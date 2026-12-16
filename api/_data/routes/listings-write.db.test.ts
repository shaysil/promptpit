// Code posts and listing writes (PLAN MK.5, MK-spec §1, §2): `POST /posts` with `type: 'code'` and `listing`,
// `PUT` and `DELETE /posts/:id/listing`, and what a post edit does to its listing. Real Better Auth, real Postgres;
// GitHub answers from msw (the template flag).
import { eq } from 'drizzle-orm'
import { HttpResponse } from 'msw'
import { http } from 'msw/http'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { DATA_ROUTES } from '../../../shared/data-api.ts'
import type { Listing, ListingInput, Post } from '../../../shared/domain/types.ts'
import { MARKET_ROUTES, type ListingWire } from '../../../shared/market-api.ts'
import { marketSearchText } from '../../../shared/rules/market.ts'
import type { SessionUser } from '../../_auth/session.ts'
import type { Db } from '../../_db/client.ts'
import { listings, marketActions, posts } from '../../_db/schema.ts'
import { clearContent, client, signUpCast, type Person } from '../../_test/cast.ts'
import { createTestDb } from '../../_test/db.ts'
import { GITHUB_API, githubFixture, repoHandler } from '../../_test/github.ts'
import { createTestApp, type TestApp } from '../../_test/request.ts'
import { server as msw } from '../../_test/setup.ts'
import { createListingsServer } from '../repos/listings.ts'
import { createPostsServer } from '../repos/posts.ts'

type Handle = Awaited<ReturnType<typeof createTestDb>>
let handle: Handle
let app: TestApp
let admin: Person, a: Person, b: Person
let as: (p: Person) => ReturnType<typeof client>

beforeAll(async () => {
  handle = await createTestDb()
  app = createTestApp(handle.db)
  ;[admin, a, b] = (await signUpCast(app, ['Owner Admin', 'Ava Author', 'Ben Reader'])) as [Person, Person, Person]
  as = (p) => client(app, p.cookie)
})
afterAll(async () => {
  await handle.drop()
})
/** A new route set: its GitHub answers (kept 60 s per repo) start empty. A test calls it before it changes what GitHub says. */
const renew = () => {
  app = createTestApp(handle.db)
}
beforeEach(async () => {
  renew()
  await clearContent(handle.db)
  await handle.db.delete(marketActions) // the 10-in-10-minutes limit would carry over between tests
})

const db = () => handle.db
const REPO_URL = 'https://github.com/mdn/dom-examples'
const LISTING: ListingInput = { title: 'Debounce helper', category: 'code_snippets', tags: ['js'] }
const templateRepo = (isTemplate: boolean) =>
  repoHandler({
    ...githubFixture('repo-plain'),
    name: 'dom-examples',
    full_name: 'mdn/dom-examples',
    owner: { login: 'mdn' },
    html_url: REPO_URL,
    is_template: isTemplate,
  })
/** Counts the GitHub repo calls of a test; serves `isTemplate` for mdn/dom-examples. */
function countedTemplate(isTemplate: boolean) {
  const calls = { n: 0 }
  msw.use(
    repoHandler(
      {
        ...githubFixture('repo-plain'),
        name: 'dom-examples',
        full_name: 'mdn/dom-examples',
        owner: { login: 'mdn' },
        html_url: REPO_URL,
        is_template: isTemplate,
      },
      () => {
        calls.n++
      },
    ),
  )
  return calls
}
const githubAnswers = (status: number) => http.get(`${GITHUB_API}/repos/mdn/dom-examples`, () => new HttpResponse(null, { status }))

const create = (p: Person, body: unknown) => as(p)<Post>('POST', DATA_ROUTES.posts(), body)
const put = (p: Person, id: string, body: unknown = LISTING) => as(p)<ListingWire>('PUT', MARKET_ROUTES.postListing(id), body)
const unlist = (p: Person, id: string) => as(p)('DELETE', MARKET_ROUTES.postListing(id))
const read = (p: Person, id: string) => as(p)<Post>('GET', DATA_ROUTES.post(id))
const patch = (p: Person, id: string, body: unknown) => as(p)<Post>('PATCH', DATA_ROUTES.post(id), body)
const listingRow = async (postId: string) => (await db().select().from(listings).where(eq(listings.postId, postId)))[0]
const codePost = async (p = a, extra: object = {}) => (await create(p, { type: 'code', code: 'const x = 1', language: 'ts', ...extra })).data
const linkPost = async (p = a) => (await create(p, { type: 'link', url: REPO_URL })).data

describe('POST /posts: code posts (MK-spec §1)', () => {
  it('stores the code byte for byte (tabs, trailing spaces, CRLF, leading blank line, trailing newline, Hebrew, RLM) and returns it unchanged', async () => {
    const code = '\n\tfunction f() {  \r\n\t\t// שלום עולם ‏\r\n\t}\r\n'
    const res = await create(a, { type: 'code', code, language: 'js', sourceUrl: 'https://gist.github.com/ava/abc', caption: 'hi' })
    expect(res.status).toBe(201)
    expect(res.data).toMatchObject({ type: 'code', code, language: 'js', sourceUrl: 'https://gist.github.com/ava/abc', caption: 'hi' })
    const [row] = await db().select().from(posts).where(eq(posts.id, res.data.id))
    expect((row!.body as { code: string }).code).toBe(code)
    expect(row!.hasRepo).toBe(false)
    expect(((await read(b, res.data.id)).data as unknown as { code: string }).code).toBe(code)
  })

  it('drops an empty language and source URL, and refuses a source that is not GitHub, empty code and U+0000', async () => {
    const res = await create(a, { type: 'code', code: 'x', language: '', sourceUrl: '' })
    expect(res.status).toBe(201)
    const [row] = await db().select().from(posts).where(eq(posts.id, res.data.id))
    expect(row!.body).toEqual({ code: 'x' })
    for (const extra of [{ sourceUrl: 'https://gitlab.com/a/b' }, { code: '  \n ' }, { code: 'a\u0000b' }]) {
      expect((await create(a, { type: 'code', code: 'x', ...extra })).status, JSON.stringify(extra)).toBe(400)
    }
  })

  it('accepts 20,000 code points (emoji count once) and refuses 20,001', async () => {
    expect((await create(a, { type: 'code', code: '😀'.repeat(20_000) })).status).toBe(201)
    expect((await create(a, { type: 'code', code: '😀'.repeat(20_001) })).status).toBe(400)
  })
})

describe('POST /posts with a listing (MK-spec §2)', () => {
  it('writes the post and its listing together: title key, search text, first listing time, the wire summary', async () => {
    const res = await create(a, {
      type: 'code',
      code: 'const debounce = 1',
      caption: 'handy',
      listing: { title: 'Dé-Bounce', category: 'code_snippets', tags: ['React', 'שלום'], notes: 'Use in forms' },
    })
    expect(res.status).toBe(201)
    expect(res.data.listing).toEqual({ title: 'Dé-Bounce', category: 'code_snippets', tags: ['react', 'שלום'], listed: true })
    const row = (await listingRow(res.data.id))!
    expect(row).toMatchObject({ title: 'Dé-Bounce', titleKey: 'de-bounce', tags: ['react', 'שלום'], notes: 'Use in forms', isTemplate: false, unlistedAt: null })
    expect(row.searchText).toBe(
      marketSearchText({ title: 'Dé-Bounce', tags: ['react', 'שלום'], notes: 'Use in forms', caption: 'handy', code: 'const debounce = 1' }),
    )
    expect(row.listedAt.getTime()).toBe(row.updatedAt.getTime())
    expect(await db().select().from(marketActions)).toHaveLength(1)
    // The same wire on the next read, for the author and for everyone while it is listed.
    expect((await read(a, res.data.id)).data.listing).toMatchObject({ listed: true })
    expect((await read(b, res.data.id)).data.listing).toMatchObject({ title: 'Dé-Bounce', listed: true })
  })

  it('lists a prompt post with no repo, and puts the prompt in the search text', async () => {
    const res = await create(a, { type: 'prompt', prompt: 'Summarise the changelog', listing: { title: 'Changelog', category: 'prompts', tags: [] } })
    expect(res.status).toBe(201)
    expect((await listingRow(res.data.id))!.searchText).toContain('summarise the changelog')
  })

  it('leaves neither row when the listing insert fails after the post insert', async () => {
    const failing = new Proxy(handle.db, {
      get(target, prop, receiver) {
        if (prop !== 'transaction') return Reflect.get(target, prop, receiver)
        return (callback: Parameters<Db['transaction']>[0], config?: Parameters<Db['transaction']>[1]) =>
          target.transaction(
            (tx) =>
              callback(
                new Proxy(tx, {
                  get(t, p, r) {
                    if (p !== 'insert') return Reflect.get(t, p, r)
                    return (table: unknown) => {
                      if (table === listings) throw new Error('listing insert failed')
                      return t.insert(table as typeof posts)
                    }
                  },
                }) as typeof tx,
              ),
            config,
          )
      },
    }) as Db
    const me: SessionUser = { userId: a.id, email: a.email, role: 'member' }
    await expect(createPostsServer(failing).create(me, { type: 'code', code: 'x', listing: LISTING })).rejects.toThrow('listing insert failed')
    expect(await db().select().from(posts)).toHaveLength(0)
    expect(await db().select().from(listings)).toHaveLength(0)
    expect(await db().select().from(marketActions)).toHaveLength(0)
  })

  it('refuses a link with no repo (not_listable), a text post, a bad listing and a category that is not one, and stores nothing', async () => {
    const link = await create(a, { type: 'link', url: 'https://example.com/', listing: LISTING })
    expect(link.status).toBe(400)
    expect(link.error).toMatchObject({ code: 'invalid_input', reason: 'not_listable' })
    for (const body of [
      { type: 'text', caption: 'x', listing: LISTING },
      { type: 'code', code: 'x', listing: { ...LISTING, title: '  ' } },
      { type: 'code', code: 'x', listing: { ...LISTING, category: 'nope' } },
      { type: 'code', code: 'x', listing: { ...LISTING, tags: ['a', 'b', 'c', 'd', 'e', 'f'] } },
    ]) {
      const res = await create(a, body)
      expect(res.status, JSON.stringify(body)).toBe(400)
      expect(res.error?.code, JSON.stringify(body)).toBe('invalid_input')
    }
    expect(await db().select().from(posts)).toHaveLength(0)
  })

  it('reads the repo flag from GitHub: Templates needs a template repo (template_only), and a template shows isTemplate', async () => {
    msw.use(templateRepo(false))
    const refused = await create(a, { type: 'link', url: REPO_URL, listing: { ...LISTING, category: 'templates' } })
    expect(refused.status).toBe(400)
    expect(refused.error).toMatchObject({ reason: 'template_only' })
    expect(await db().select().from(posts)).toHaveLength(0)

    renew()
    msw.use(templateRepo(true))
    const ok = await create(a, { type: 'link', url: REPO_URL, listing: { ...LISTING, category: 'templates' } })
    expect(ok.status).toBe(201)
    expect((await listingRow(ok.data.id))!.isTemplate).toBe(true)
  })

  it('lists a prompt post that has a repo: the repo flag is read, and Templates is allowed for a template', async () => {
    const calls = countedTemplate(true)
    const res = await create(a, { type: 'prompt', prompt: 'p', repo: { owner: 'mdn', name: 'dom-examples', url: REPO_URL }, listing: { ...LISTING, category: 'templates' } })
    expect(res.status).toBe(201)
    expect(calls.n).toBe(1)
    expect((await listingRow(res.data.id))!.isTemplate).toBe(true)
  })

  it('the 11th listing write in 10 minutes is rate_limited with reason listing_rate and the post is not stored', async () => {
    const post = (await create(a, { type: 'code', code: 'x' })).data
    for (let i = 0; i < 10; i++) expect((await put(a, post.id)).status).toBe(200)
    const res = await create(a, { type: 'code', code: 'y', listing: LISTING })
    expect(res.status).toBe(429)
    expect(res.error).toMatchObject({ code: 'rate_limited', reason: 'listing_rate' })
    expect(await db().select().from(posts)).toHaveLength(1)
  })

  it('a person at the limit makes no GitHub call for a listing with a repo', async () => {
    const post = await linkPost()
    msw.use(templateRepo(false))
    for (let i = 0; i < 10; i++) expect((await put(a, post.id)).status).toBe(200)
    renew() // the 60 s answers are gone
    const calls = countedTemplate(false)
    expect((await put(a, post.id)).error).toMatchObject({ reason: 'listing_rate' })
    expect((await create(a, { type: 'link', url: REPO_URL, listing: LISTING })).error).toMatchObject({ reason: 'listing_rate' })
    expect(calls.n).toBe(0)
  })
})

describe('PUT /posts/:id/listing', () => {
  it('lists the author\'s post, then edits the listing; the wire has no save or rating of the author', async () => {
    const post = await codePost()
    const res = await put(a, post.id, { ...LISTING, notes: 'n' })
    expect(res.status).toBe(200)
    expect(res.data).toMatchObject({ postId: post.id, title: 'Debounce helper', notes: 'n', listed: true, viewerSaved: false, saveCount: 0, usedCount: 0, ratingCount: 0, ratingSum: 0 })
    const first = (await listingRow(post.id))!
    const edited = await put(a, post.id, { title: 'Other title', category: 'scripts_tools', tags: ['x', 'X'] })
    expect(edited.data).toMatchObject({ title: 'Other title', category: 'scripts_tools', tags: ['x'], listed: true })
    expect(edited.data.notes).toBeUndefined()
    const row = (await listingRow(post.id))!
    expect(row.titleKey).toBe('other title')
    expect(row.listedAt).toEqual(first.listedAt)
    expect(row.searchText).not.toContain('debounce')
  })

  it('only the author: another member and the admin get forbidden, a missing post is not_found, and nothing is written', async () => {
    const post = await codePost()
    expect((await put(b, post.id)).status).toBe(403)
    expect((await put(admin, post.id)).status).toBe(403)
    expect((await unlist(b, post.id)).status).toBe(403)
    expect((await put(a, 'nope')).status).toBe(404)
    expect(await listingRow(post.id)).toBeUndefined()
    expect(await db().select().from(marketActions)).toHaveLength(0)
  })

  it('refuses a text post and a link with no repo (not_listable) and a bad body', async () => {
    const text = (await create(a, { type: 'text', caption: 'hello' })).data
    const link = (await create(a, { type: 'link', url: 'https://example.com/' })).data
    for (const id of [text.id, link.id]) {
      const res = await put(a, id)
      expect(res.status).toBe(400)
      expect(res.error).toMatchObject({ reason: 'not_listable' })
    }
    const post = await codePost()
    for (const body of [{ ...LISTING, title: '' }, { ...LISTING, extra: 1 }, { ...LISTING, tags: ['has space!'] }, { title: 'x' }]) {
      expect((await put(a, post.id, body)).status, JSON.stringify(body)).toBe(400)
    }
    expect(await db().select().from(listings)).toHaveLength(0)
  })

  it('removing keeps the post and the row; the author sees listed:false, others see no listing; relisting keeps the counts and the first listed_at', async () => {
    const post = await codePost()
    await put(a, post.id)
    await db().update(listings).set({ saveCount: 3, usedCount: 2, ratingCount: 1, ratingSum: 5 }).where(eq(listings.postId, post.id))
    const first = (await listingRow(post.id))!

    expect((await unlist(a, post.id)).status).toBe(204)
    expect((await unlist(a, post.id)).status).toBe(204) // idempotent
    expect((await read(a, post.id)).data.listing).toMatchObject({ listed: false })
    expect((await read(b, post.id)).data.listing).toBeUndefined()
    const feed = (await as(b)<{ items: Post[] }>('GET', DATA_ROUTES.feed())).data.items
    expect(feed[0]!.listing).toBeUndefined()
    expect((await as(a)<{ items: Post[] }>('GET', DATA_ROUTES.feed())).data.items[0]!.listing).toMatchObject({ listed: false })
    const off = (await listingRow(post.id))!
    expect(off.unlistedAt).not.toBeNull()
    expect(off).toMatchObject({ saveCount: 3, usedCount: 2, ratingCount: 1, ratingSum: 5 })

    await new Promise((r) => setTimeout(r, 5))
    const again = await put(a, post.id, { ...LISTING, title: 'Back again' })
    expect(again.data).toMatchObject({ listed: true, title: 'Back again', saveCount: 3, usedCount: 2, ratingCount: 1, ratingSum: 5 })
    const row = (await listingRow(post.id))!
    expect(row.unlistedAt).toBeNull()
    expect(row.listedAt).toEqual(first.listedAt)
    expect(row.updatedAt.getTime()).toBeGreaterThan(first.updatedAt.getTime())
    expect((await read(b, post.id)).data.listing).toMatchObject({ title: 'Back again', listed: true })
  })

  it('removing a post that was never listed is 204 and writes nothing', async () => {
    const post = await codePost()
    expect((await unlist(a, post.id)).status).toBe(204)
    expect(await listingRow(post.id)).toBeUndefined()
    expect((await unlist(a, 'nope')).status).toBe(404)
  })

  it('the 11th write in 10 minutes is rate_limited; the first 10 are kept', async () => {
    const post = await codePost()
    for (let i = 0; i < 10; i++) expect((await put(a, post.id, { ...LISTING, title: `v${i}` })).status).toBe(200)
    const res = await put(a, post.id, { ...LISTING, title: 'v10' })
    expect(res.status).toBe(429)
    expect(res.error).toMatchObject({ code: 'rate_limited', reason: 'listing_rate' })
    expect((await listingRow(post.id))!.title).toBe('v9')
    // Removing is not a listing write, and another person has their own allowance.
    expect((await unlist(a, post.id)).status).toBe(204)
    const mine = await codePost(b)
    expect((await put(b, mine.id)).status).toBe(200)
  })

  it('deleting the post removes its listing', async () => {
    const post = await codePost()
    await put(a, post.id)
    expect((await as(a)('DELETE', DATA_ROUTES.post(post.id))).status).toBe(204)
    expect(await listingRow(post.id)).toBeUndefined()
  })
})

describe('the template flag (MK-spec §2: Templates, GitHub unavailable, a repo that stops being one)', () => {
  const templates: ListingInput = { ...LISTING, category: 'templates' }

  it('GitHub rate-limited keeps the stored true; off becomes false at the next edit, which then refuses Templates', async () => {
    const post = await linkPost()
    msw.use(templateRepo(true))
    expect((await put(a, post.id, templates)).data).toMatchObject({ isTemplate: true, category: 'templates' })

    renew()
    msw.use(githubAnswers(429))
    expect((await put(a, post.id, { ...templates, title: 'Starter' })).data).toMatchObject({ isTemplate: true, title: 'Starter' })
    renew()
    msw.use(githubAnswers(502))
    expect((await put(a, post.id, templates)).data).toMatchObject({ isTemplate: true })

    renew()
    msw.use(templateRepo(false))
    const refused = await put(a, post.id, templates)
    expect(refused.status).toBe(400)
    expect(refused.error).toMatchObject({ reason: 'template_only' })
    expect((await listingRow(post.id))!.isTemplate).toBe(true) // the refused write changed nothing
    const other = await put(a, post.id, LISTING)
    expect(other.data).toMatchObject({ category: 'code_snippets' })
    expect(other.data.isTemplate).toBeUndefined()
  })

  it('a new listing whose flag GitHub cannot read starts as false, so Templates is refused', async () => {
    const post = await linkPost()
    msw.use(githubAnswers(429))
    const res = await put(a, post.id, templates)
    expect(res.status).toBe(400)
    expect(res.error).toMatchObject({ reason: 'template_only' })
    expect((await put(a, post.id, LISTING)).data.isTemplate).toBeUndefined()
  })

  it('saving the post reads the flag again: a repo that stopped being a template is not one at once, and Templates stays until the listing is edited', async () => {
    const post = await linkPost()
    msw.use(templateRepo(true))
    await put(a, post.id, templates)
    renew()
    msw.use(templateRepo(false))
    expect((await patch(a, post.id, { caption: 'edited' })).status).toBe(200)
    expect(await listingRow(post.id)).toMatchObject({ isTemplate: false, category: 'templates' })
  })

  it('applies the new flag even when the edit changes nothing in the post (editedAt stays null)', async () => {
    msw.use(templateRepo(true))
    const post = (await create(a, { type: 'link', url: REPO_URL, caption: 'same' })).data
    await put(a, post.id, templates)
    renew()
    msw.use(templateRepo(false))
    expect((await patch(a, post.id, { caption: 'same' })).status).toBe(200)
    expect(await listingRow(post.id)).toMatchObject({ isTemplate: false })
    expect((await db().select().from(posts).where(eq(posts.id, post.id)))[0]!.editedAt).toBeNull()
  })

  it('a stored template flag is not reused for another repo: moved with GitHub rate-limited it is false; relisting after an unlisted move refuses Templates', async () => {
    const OTHER = 'https://github.com/mdn/webaudio-examples'
    const post = await linkPost()
    msw.use(templateRepo(true))
    await put(a, post.id, templates)
    renew()
    msw.use(http.get(`${GITHUB_API}/repos/mdn/webaudio-examples`, () => new HttpResponse(null, { status: 429 })))
    expect((await patch(a, post.id, { url: OTHER })).status).toBe(200)
    expect((await listingRow(post.id))!.isTemplate).toBe(false)

    // Unlisted: the post moves back to the template repo and then to another one while GitHub is down; relisting cannot say it is a template.
    renew()
    msw.use(templateRepo(true))
    await patch(a, post.id, { url: REPO_URL })
    await put(a, post.id, templates)
    expect((await listingRow(post.id))!.isTemplate).toBe(true)
    await unlist(a, post.id)
    expect((await patch(a, post.id, { url: OTHER })).status).toBe(200)
    expect((await listingRow(post.id))!.isTemplate).toBe(false)
    renew()
    msw.use(githubAnswers(429), http.get(`${GITHUB_API}/repos/mdn/webaudio-examples`, () => new HttpResponse(null, { status: 429 })))
    const res = await put(a, post.id, templates)
    expect(res.status).toBe(400)
    expect(res.error).toMatchObject({ reason: 'template_only' })
  })

  it('asks GitHub once for two quick edits of a listed post (the answer is kept for a minute)', async () => {
    msw.use(templateRepo(false))
    const post = await linkPost()
    await put(a, post.id)
    renew()
    const calls = countedTemplate(false)
    await Promise.all([patch(a, post.id, { caption: 'one' }), patch(a, post.id, { caption: 'two' })])
    await patch(a, post.id, { caption: 'three' })
    expect(calls.n).toBe(1)
  })

  it('the post edited to another repository while GitHub is asked: PUT is a conflict post_changed and writes nothing', async () => {
    const post = await linkPost()
    msw.use(
      http.get(`${GITHUB_API}/repos/mdn/dom-examples`, async () => {
        const other = { owner: 'mdn', name: 'webaudio-examples', url: 'https://github.com/mdn/webaudio-examples' }
        await db().update(posts).set({ body: { url: other.url, repo: other } }).where(eq(posts.id, post.id))
        return HttpResponse.json({ ...githubFixture('repo-plain'), name: 'dom-examples', full_name: 'mdn/dom-examples', owner: { login: 'mdn' }, is_template: true })
      }),
    )
    const res = await put(a, post.id, { ...LISTING, category: 'templates' })
    expect(res.status).toBe(409)
    expect(res.error).toMatchObject({ code: 'conflict', reason: 'post_changed' })
    expect(await listingRow(post.id)).toBeUndefined()
    expect(await db().select().from(marketActions)).toHaveLength(0)
  })

  it('a code post has no repo: it is never a template, and no GitHub call is made for it', async () => {
    const calls = countedTemplate(true)
    const post = await codePost()
    const res = await put(a, post.id, templates)
    expect(calls.n).toBe(0)
    expect(res.status).toBe(400)
    expect(res.error).toMatchObject({ reason: 'template_only' })
  })
})

describe('editing a post that is listed', () => {
  it('a caption edit updates the search text; so does a code edit', async () => {
    const post = await codePost(a, { caption: 'first words' })
    await put(a, post.id)
    expect((await listingRow(post.id))!.searchText).toContain('first words')
    await patch(a, post.id, { caption: 'second words' })
    const row = (await listingRow(post.id))!
    expect(row.searchText).toContain('second words')
    expect(row.searchText).not.toContain('first words')
    await patch(a, post.id, { code: 'let zebra = 2' })
    expect((await listingRow(post.id))!.searchText).toContain('zebra')
    expect((await listingRow(post.id))!.searchText).not.toContain('const x')
  })

  it('a prompt edit updates the search text of an unlisted listing too, so a later listing is right', async () => {
    const post = (await create(a, { type: 'prompt', prompt: 'alpha prompt', listing: { title: 'P', category: 'prompts', tags: [] } })).data
    await unlist(a, post.id)
    await patch(a, post.id, { prompt: 'omega prompt' })
    expect((await listingRow(post.id))!.searchText).toContain('omega')
  })

  it('a listed link edited to an address that is no repo is a conflict "listed" and changes nothing; unlisted it is allowed', async () => {
    msw.use(templateRepo(false))
    const post = await linkPost()
    await put(a, post.id)
    const res = await patch(a, post.id, { url: 'https://example.com/' })
    expect(res.status).toBe(409)
    expect(res.error).toMatchObject({ code: 'conflict', reason: 'listed', message: 'Remove it from the market first' })
    expect(((await read(a, post.id)).data as unknown as { url: string }).url).toBe(REPO_URL)

    await unlist(a, post.id)
    expect((await patch(a, post.id, { url: 'https://example.com/' })).status).toBe(200)
  })

  it('a listed link moved to another repository takes that repository\'s flag', async () => {
    const post = await linkPost()
    msw.use(templateRepo(true))
    await put(a, post.id, { ...LISTING, category: 'templates' })
    renew()
    msw.use(
      repoHandler({
        ...githubFixture('repo-plain'),
        name: 'webaudio-examples',
        full_name: 'mdn/webaudio-examples',
        owner: { login: 'mdn' },
        html_url: 'https://github.com/mdn/webaudio-examples',
        is_template: false,
      }),
    )
    expect((await patch(a, post.id, { url: 'https://github.com/mdn/webaudio-examples' })).status).toBe(200)
    expect((await listingRow(post.id))!.isTemplate).toBe(false)
  })

  it('an edit by another member is forbidden and leaves the listing alone', async () => {
    const post = await codePost(a, { caption: 'mine' })
    await put(a, post.id)
    const before = (await listingRow(post.id))!
    expect((await patch(b, post.id, { caption: 'theirs' })).status).toBe(403)
    expect(await listingRow(post.id)).toEqual(before)
  })
})

describe('the Listing wire type', () => {
  it('has the fields of a Listing', async () => {
    const post = await codePost()
    const wire: Listing = (await put(a, post.id)).data
    expect(Object.keys(wire).sort()).toEqual(
      ['category', 'listed', 'listedAt', 'postId', 'ratingCount', 'ratingSum', 'saveCount', 'tags', 'title', 'updatedAt', 'usedCount', 'viewerSaved'].sort(),
    )
  })
})

describe('createListingsServer (the repository)', () => {
  const me = (): SessionUser => ({ userId: a.id, email: a.email, role: 'member' })

  it('the 11th write passes once the first one is 10 minutes old (the clock is injected), and not a moment before', async () => {
    const post = await codePost()
    let at = new Date('2026-12-16T10:00:00.000Z')
    const server = createListingsServer(handle.db, { now: () => at })
    for (let i = 0; i < 10; i++) await server.put(me(), post.id, LISTING)
    at = new Date(at.getTime() + 10 * 60_000 - 1)
    await expect(server.put(me(), post.id, LISTING)).rejects.toMatchObject({ code: 'rate_limited', reason: 'listing_rate' })
    at = new Date(at.getTime() + 1)
    await expect(server.put(me(), post.id, LISTING)).resolves.toMatchObject({ listed: true })
  })

  it('prunes only the log rows of the same person that are older than a day', async () => {
    const mine = await codePost()
    await codePost(b)
    const old = new Date('2026-12-14T10:00:00.000Z')
    const at = new Date('2026-12-16T10:00:00.000Z')
    await db().insert(marketActions).values([
      { id: 'old-a', userId: a.id, kind: 'listing', createdAt: old },
      { id: 'old-b', userId: b.id, kind: 'listing', createdAt: old },
    ])
    await createListingsServer(handle.db, { now: () => at }).put(me(), mine.id, LISTING)
    const ids = (await db().select().from(marketActions)).map((r) => r.id)
    expect(ids).not.toContain('old-a')
    expect(ids).toContain('old-b')
  })

  it('unlist says whether it changed anything: true once, then false; false when it was never listed', async () => {
    const post = await codePost()
    const server = createListingsServer(handle.db)
    expect(await server.unlist(me(), post.id)).toBe(false)
    await server.put(me(), post.id, LISTING)
    expect(await server.unlist(me(), post.id)).toBe(true)
    expect(await server.unlist(me(), post.id)).toBe(false)
  })
})
