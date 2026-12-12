// The preview a link post stores is the server's, and only for the post's own address (PLAN M7.2 review). The routes
// give the repository the preview they read; these tests call the repository itself with a preview that is wrong.
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { LinkPreview, Post } from '../../../shared/domain/types.ts'
import type { SessionUser } from '../../_auth/session.ts'
import { posts } from '../../_db/schema.ts'
import { createTestDb, resetTestDb } from '../../_test/db.ts'
import { makeUser } from '../../_test/factories.ts'
import { createPostsServer } from './posts.ts'

type Handle = Awaited<ReturnType<typeof createTestDb>>
let handle: Handle
let me: SessionUser
beforeAll(async () => {
  handle = await createTestDb()
})
afterAll(async () => {
  await handle.drop()
})
beforeEach(async () => {
  await resetTestDb(handle)
  const user = await makeUser(handle.db, { handle: 'ava' })
  me = { userId: user.id, email: 'ava@x.io', role: 'member' }
})

const PAGE = 'https://site.test/article'
const OTHER = 'https://site.test/other'
const preview = (url: string, extra: Partial<LinkPreview> = {}): LinkPreview => ({
  url,
  title: 'The page',
  siteName: 'Site',
  fetchedAt: '2026-12-12T10:00:00.000Z',
  ...extra,
})
const server = () => createPostsServer(handle.db)
const stored = async (post: Post) => {
  const [row] = await handle.db.select().from(posts).where(eq(posts.id, post.id))
  return (row!.body as { preview?: LinkPreview }).preview
}

describe('create with a preview', () => {
  it('stores the preview of the post\'s own address', async () => {
    const post = await server().create(me, { type: 'link', url: PAGE }, preview(PAGE))
    expect(await stored(post)).toEqual(preview(PAGE))
  })

  it('stores nothing for a preview of another address, a repository, a preview the schema refuses, or one in the input', async () => {
    const other = await server().create(me, { type: 'link', url: PAGE }, preview(OTHER))
    expect(await stored(other)).toBeUndefined()
    const repoUrl = 'https://github.com/mdn/dom-examples'
    const repo = await server().create(me, { type: 'link', url: repoUrl }, preview(repoUrl))
    expect(await stored(repo)).toBeUndefined()
    const refused = await server().create(me, { type: 'link', url: PAGE }, preview(PAGE, { title: 'x'.repeat(301) }))
    expect(await stored(refused)).toBeUndefined()
    const sent = await server().create(me, { type: 'link', url: PAGE, preview: preview(PAGE) })
    expect(await stored(sent)).toBeUndefined()
  })
})

describe('update with a preview', () => {
  const link = () => server().create(me, { type: 'link', url: PAGE })

  it('stores the preview of the new address', async () => {
    const post = await link()
    await server().update(me, post.id, { url: OTHER }, preview(OTHER))
    expect(await stored(post)).toEqual(preview(OTHER))
  })

  it('stores nothing for a preview of another address, a repository address, or a preview the schema refuses, and drops the old one', async () => {
    const post = await server().create(me, { type: 'link', url: PAGE }, preview(PAGE))
    await server().update(me, post.id, { url: OTHER }, preview(PAGE))
    expect(await stored(post)).toBeUndefined()
    await server().update(me, post.id, { url: 'https://site.test/third' }, preview('https://site.test/third', { title: 'x'.repeat(301) }))
    expect(await stored(post)).toBeUndefined()
    const repoUrl = 'https://github.com/mdn/dom-examples'
    await server().update(me, post.id, { url: repoUrl }, preview(repoUrl))
    expect(await stored(post)).toBeUndefined()
  })
})
