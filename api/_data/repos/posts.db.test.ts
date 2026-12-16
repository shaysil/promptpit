// The preview a link post stores is the server's, and only for the post's own address (PLAN M7.2 review). The routes
// give the repository the preview they read; these tests call the repository itself with a preview that is wrong.
import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { newId } from '../../../shared/domain/ids.ts'
import type { LinkPreview, Post, PostImage } from '../../../shared/domain/types.ts'
import { mediaKey, thumbKey, uploadKey } from '../../../shared/rules/media.ts'
import type { SessionUser } from '../../_auth/session.ts'
import { media, postImages, posts } from '../../_db/schema.ts'
import type { Db } from '../../_db/client.ts'
import { createTestDb, resetTestDb } from '../../_test/db.ts'
import { makeUser } from '../../_test/factories.ts'
import { MemoryBlobStore } from '../../_test/memory-blob-store.ts'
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
  blobs = new MemoryBlobStore()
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
const server = () => createPostsServer(handle.db, { blobs: () => blobs })
let blobs: MemoryBlobStore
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

// ---- Images on posts (PLAN IM.10, IM-spec §1 to §3) ----------------------------------------------------------------

const HOUR = 3_600_000

/** A ready, unattached image of `ownerId` in the table and in the bucket (original, and a thumbnail when asked), as `complete` leaves it. */
async function ready(ownerId: string, o: { kind?: 'post' | 'avatar'; status?: 'pending' | 'ready'; thumb?: boolean; ageHours?: number } = {}): Promise<string> {
  const id = newId()
  await handle.db.insert(media).values({
    id,
    ownerId,
    kind: o.kind ?? 'post',
    mime: 'image/webp',
    width: 40,
    height: 30,
    bytes: 1000,
    status: o.status ?? 'ready',
    thumb: 'unknown',
    createdAt: new Date(Date.now() - (o.ageHours ?? 0) * HOUR),
    isSeed: false,
  })
  if ((o.status ?? 'ready') === 'ready') {
    await blobs.put(mediaKey(id), new Uint8Array([1, 2, 3]), 'image/webp', 'unattached')
    if (o.thumb) await blobs.put(thumbKey(id), new Uint8Array([4]), 'image/webp', 'unattached')
  }
  return id
}
const rowOf = async (id: string) => (await handle.db.select().from(media).where(eq(media.id, id)))[0]
const listOf = async (postId: string) =>
  (await handle.db.select().from(postImages).where(eq(postImages.postId, postId)).orderBy(postImages.position)).map((r) => ({ mediaId: r.mediaId, alt: r.alt }))
const refused = (promise: Promise<unknown>) => expect(promise).rejects.toMatchObject({ code: 'invalid' })
const img = (mediaId: string, alt?: string): PostImage => (alt ? { mediaId, alt } : { mediaId })

describe('create with images', () => {
  it('attaches an image post: sets attachedAt, tags the original and the thumbnail attached, and returns the images with their size', async () => {
    const id = await ready(me.userId, { thumb: true })
    const post = await server().create(me, { type: 'image', caption: 'Look', images: [img(id, 'A chart')] })
    expect(post).toMatchObject({ type: 'image', images: [{ mediaId: id, alt: 'A chart', width: 40, height: 30, mime: 'image/webp', thumbReady: false }] })
    expect((await rowOf(id))!.attachedAt).toBeInstanceOf(Date)
    expect(blobs.stateOf(mediaKey(id))).toBe('attached')
    expect(blobs.stateOf(thumbKey(id))).toBe('attached')
    expect(await listOf(post.id)).toEqual([{ mediaId: id, alt: 'A chart' }])
    const read = await server().get(post.id)
    expect((read as { images: unknown }).images).toEqual((post as { images: unknown }).images)
  })

  it('tags the original before the thumbnail', async () => {
    const id = await ready(me.userId, { thumb: true })
    await server().create(me, { type: 'image', images: [img(id)] })
    expect(blobs.tagAttempts()).toEqual([mediaKey(id), thumbKey(id)])
  })

  it('keeps the order of the list, and takes 0 to 4 images on prompt and link posts, none being the same as no field', async () => {
    const ids = [await ready(me.userId), await ready(me.userId), await ready(me.userId)]
    const prompt = await server().create(me, { type: 'prompt', prompt: 'p', images: [img(ids[2]!), img(ids[0]!), img(ids[1]!)] })
    expect((await listOf(prompt.id)).map((r) => r.mediaId)).toEqual([ids[2], ids[0], ids[1]])
    const none = await server().create(me, { type: 'link', url: 'https://example.com/', images: [] })
    expect('images' in none).toBe(false)
    const link = await server().create(me, { type: 'link', url: 'https://example.com/a', images: [img(await ready(me.userId))] })
    expect((link as { images: unknown[] }).images).toHaveLength(1)
  })

  it('a code post takes 0 to 4 images with a listing, and an edit changes the list and removes the dropped ones (MK.5)', async () => {
    const ids = [await ready(me.userId), await ready(me.userId), await ready(me.userId)]
    const code = await server().create(me, {
      type: 'code',
      code: 'x',
      images: [img(ids[0]!), img(ids[1]!)],
      listing: { title: 'T', category: 'code_snippets', tags: [] },
    })
    expect((await listOf(code.id)).map((r) => r.mediaId)).toEqual([ids[0], ids[1]])
    expect(code.listing).toMatchObject({ listed: true })
    const edited = await server().update(me, code.id, { images: [img(ids[2]!), img(ids[0]!)] })
    expect((await listOf(code.id)).map((r) => r.mediaId)).toEqual([ids[2], ids[0]])
    expect((edited as { images: unknown[] }).images).toHaveLength(2)
    expect(await rowOf(ids[1]!)).toBeUndefined()
    const none = await server().update(me, code.id, { images: [] })
    expect('images' in none).toBe(false)
    await expect(server().create(me, { type: 'code', code: 'y', images: [] as PostImage[] })).resolves.toMatchObject({ type: 'code' })
  })

  it('answers invalid for another person\'s image, a pending one, an avatar, one on another post, a missing one and one near 24 h old, leaving nothing behind', async () => {
    const other = await makeUser(handle.db, { handle: 'ben' })
    const theirs = await ready(other.id)
    const pending = await ready(me.userId, { status: 'pending' })
    const avatar = await ready(me.userId, { kind: 'avatar' })
    const old = await ready(me.userId, { ageHours: 23.5 })
    const taken = await ready(me.userId)
    await server().create(me, { type: 'image', images: [img(taken)] })
    for (const id of [theirs, pending, avatar, old, taken, newId()]) {
      await refused(server().create(me, { type: 'image', images: [img(id)] }))
    }
    expect(await handle.db.select().from(posts)).toHaveLength(1)
    expect(await handle.db.select().from(postImages)).toHaveLength(1)
    expect((await rowOf(theirs))!.attachedAt).toBeNull()
    expect(blobs.stateOf(mediaKey(theirs))).toBe('unattached')
    // the good image next to a bad one is not attached either
    const good = await ready(me.userId)
    await refused(server().create(me, { type: 'image', images: [img(good), img(theirs)] }))
    expect((await rowOf(good))!.attachedAt).toBeNull()
    expect(blobs.stateOf(mediaKey(good))).toBe('unattached')
  })

  it('refuses 5 images, none on an image post, and images on a text or video post', async () => {
    const ids = await Promise.all([1, 2, 3, 4, 5].map(() => ready(me.userId)))
    await refused(server().create(me, { type: 'image', images: ids.map((id) => img(id)) }))
    await refused(server().create(me, { type: 'image', images: [] }))
    await refused(server().create(me, { type: 'text', caption: 'x', images: [img(ids[0]!)] } as never))
    await refused(server().create(me, { type: 'prompt', prompt: 'p', images: ids.map((id) => img(id)) }))
    expect(await handle.db.select().from(posts)).toHaveLength(0)
  })

  it('lets only one of two requests that use the same image win, the other gets invalid and not a 500', async () => {
    const id = await ready(me.userId)
    const results = await Promise.allSettled([
      server().create(me, { type: 'image', images: [img(id)] }),
      server().create(me, { type: 'image', images: [img(id)] }),
    ])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    const lost = results.find((r) => r.status === 'rejected') as PromiseRejectedResult
    expect(lost.reason).toMatchObject({ code: 'invalid' })
    expect(await handle.db.select().from(postImages)).toHaveLength(1)
  })

  it('a commit that fails after the tagging leaves the object attached, no post, no image row, an unattached media row, and a retry works', async () => {
    const id = await ready(me.userId, { thumb: true })
    // The transaction runs to its end, then fails as a commit would (Drizzle rolls back when the callback throws).
    const failing = new Proxy(handle.db, {
      get(target, prop, receiver) {
        if (prop !== 'transaction') return Reflect.get(target, prop, receiver)
        return (callback: Parameters<Db['transaction']>[0], config?: Parameters<Db['transaction']>[1]) =>
          target.transaction(async (tx) => {
            await callback(tx)
            throw new Error('connection lost at commit')
          }, config)
      },
    }) as Db
    const broken = createPostsServer(failing, { blobs: () => blobs })
    await expect(broken.create(me, { type: 'image', images: [img(id)] })).rejects.toThrow('connection lost at commit')
    expect(blobs.stateOf(mediaKey(id))).toBe('attached') // an orphan for npm run media:orphans, never a lost image
    expect(blobs.stateOf(thumbKey(id))).toBe('attached')
    expect(await handle.db.select().from(posts)).toHaveLength(0)
    expect(await handle.db.select().from(postImages)).toHaveLength(0)
    expect((await rowOf(id))!.attachedAt).toBeNull()
    const post = await server().create(me, { type: 'image', images: [img(id)] })
    expect(await listOf(post.id)).toHaveLength(1)
  })

  it('a failing tag call fails the post and leaves the image unattached', async () => {
    const id = await ready(me.userId)
    vi.spyOn(blobs, 'setStateTag').mockRejectedValueOnce(new Error('bucket down'))
    await expect(server().create(me, { type: 'image', images: [img(id)] })).rejects.toThrow('bucket down')
    expect(await handle.db.select().from(posts)).toHaveLength(0)
    expect((await rowOf(id))!.attachedAt).toBeNull()
  })
})

describe('edit images', () => {
  const imagePost = async (n: number, o: { thumb?: boolean } = {}) => {
    const ids = []
    for (let i = 0; i < n; i++) ids.push(await ready(me.userId, o))
    const post = await server().create(me, { type: 'image', images: ids.map((id, i) => img(id, `alt ${i}`)) })
    return { post, ids }
  }

  it('removing 1 of 3 deletes its row and its objects and keeps the others', async () => {
    const { post, ids } = await imagePost(3, { thumb: true })
    const edited = await server().update(me, post.id, { images: [img(ids[0]!, 'alt 0'), img(ids[2]!, 'alt 2')] })
    expect((edited as { images: { mediaId: string }[] }).images.map((i) => i.mediaId)).toEqual([ids[0], ids[2]])
    expect(edited.editedAt).toBeDefined()
    expect(await rowOf(ids[1]!)).toBeUndefined()
    expect(blobs.keys()).not.toContain(mediaKey(ids[1]!))
    expect(blobs.keys()).not.toContain(thumbKey(ids[1]!))
    for (const id of [ids[0]!, ids[2]!]) {
      expect(await rowOf(id)).toBeDefined()
      expect(blobs.keys()).toContain(mediaKey(id))
    }
    expect(await listOf(post.id)).toEqual([{ mediaId: ids[0], alt: 'alt 0' }, { mediaId: ids[2], alt: 'alt 2' }])
  })

  it('persists a reorder and new descriptions, and an edit that changes nothing leaves edited_at alone', async () => {
    const { post, ids } = await imagePost(3)
    const edited = await server().update(me, post.id, { images: [img(ids[2]!, 'last'), img(ids[0]!), img(ids[1]!, 'alt 1')] })
    expect(await listOf(post.id)).toEqual([{ mediaId: ids[2], alt: 'last' }, { mediaId: ids[0], alt: null }, { mediaId: ids[1], alt: 'alt 1' }])
    expect(edited.editedAt).toBeDefined()
    expect((await server().get(post.id)) as { images: { alt?: string }[] }).toMatchObject({ images: [{ alt: 'last' }, {}, { alt: 'alt 1' }] })
    const again = await server().update(me, post.id, { images: [img(ids[2]!, 'last'), img(ids[0]!), img(ids[1]!, 'alt 1')] })
    expect(again.editedAt).toBe(edited.editedAt)
  })

  it('adds a new ready image, tagged attached, and refuses another person\'s or an already used one', async () => {
    const { post, ids } = await imagePost(1)
    const fresh = await ready(me.userId, { thumb: true })
    await server().update(me, post.id, { images: [img(ids[0]!), img(fresh)] })
    expect(blobs.stateOf(mediaKey(fresh))).toBe('attached')
    expect(blobs.stateOf(thumbKey(fresh))).toBe('attached')
    const other = await makeUser(handle.db, { handle: 'ben' })
    await refused(server().update(me, post.id, { images: [img(ids[0]!), img(await ready(other.id))] }))
    const second = await imagePost(1)
    await refused(server().update(me, post.id, { images: [img(ids[0]!), img(second.ids[0]!)] }))
    expect(await listOf(post.id)).toHaveLength(2)
  })

  it('refuses an edit to 0 images on an Image post and deletes nothing', async () => {
    const { post, ids } = await imagePost(2)
    await refused(server().update(me, post.id, { images: [] }))
    expect(await listOf(post.id)).toHaveLength(2)
    expect(blobs.keys()).toContain(mediaKey(ids[0]!))
    expect(await rowOf(ids[1]!)).toBeDefined()
  })

  it('lets a prompt post drop all its images, and refuses images on a text post', async () => {
    const id = await ready(me.userId)
    const prompt = await server().create(me, { type: 'prompt', prompt: 'p', images: [img(id)] })
    const edited = await server().update(me, prompt.id, { images: [] })
    expect('images' in edited).toBe(false)
    expect(await rowOf(id)).toBeUndefined()
    expect(blobs.keys()).toEqual([])
    const text = await server().create(me, { type: 'text', caption: 'hi' })
    await refused(server().update(me, text.id, { images: [img(await ready(me.userId))] }))
  })

  it('does not let another person edit the images', async () => {
    const { post, ids } = await imagePost(1)
    const other = await makeUser(handle.db, { handle: 'ben' })
    const them: SessionUser = { userId: other.id, email: 'b@x.io', role: 'member' }
    await expect(server().update(them, post.id, { images: [img(ids[0]!, 'mine now')] })).rejects.toMatchObject({ code: 'forbidden' })
  })

  it('still answers when deleting the objects of a removed image throws', async () => {
    const { post, ids } = await imagePost(2)
    vi.spyOn(blobs, 'delete').mockRejectedValue(new Error('secret bucket detail'))
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const edited = await server().update(me, post.id, { images: [img(ids[0]!)] })
    expect((edited as { images: unknown[] }).images).toHaveLength(1)
    expect(await rowOf(ids[1]!)).toBeUndefined()
    expect(log).toHaveBeenCalled()
    expect(JSON.stringify(log.mock.calls)).not.toContain('secret bucket detail')
    log.mockRestore()
  })
})

describe('delete a post with images', () => {
  it('deletes the rows, then the objects (original, thumbnail and staging leftover)', async () => {
    const ids = [await ready(me.userId, { thumb: true }), await ready(me.userId)]
    await blobs.put(uploadKey(ids[0]!), new Uint8Array([9]), 'image/webp', 'unattached')
    const post = await server().create(me, { type: 'image', images: ids.map((id) => img(id)) })
    const keep = await ready(me.userId)
    await server().remove(me, post.id)
    expect(await handle.db.select().from(postImages)).toHaveLength(0)
    expect(await handle.db.select({ id: media.id }).from(media)).toEqual([{ id: keep }])
    expect(blobs.keys()).toEqual([mediaKey(keep)])
  })

  it('an admin deletes someone else\'s post the same way', async () => {
    const id = await ready(me.userId)
    const post = await server().create(me, { type: 'image', images: [img(id)] })
    const boss = await makeUser(handle.db, { handle: 'boss', role: 'admin', email: 'boss@x.io' })
    await server().remove({ userId: boss.id, email: 'boss@x.io', role: 'admin' }, post.id)
    expect(await rowOf(id)).toBeUndefined()
    expect(blobs.keys()).toEqual([])
  })

  it('still deletes the post when removing the objects throws, and logs the error name only', async () => {
    const id = await ready(me.userId)
    const post = await server().create(me, { type: 'image', images: [img(id)] })
    vi.spyOn(blobs, 'delete').mockRejectedValue(new Error('secret bucket detail'))
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(server().remove(me, post.id)).resolves.toBeUndefined()
    expect(await handle.db.select().from(posts)).toHaveLength(0)
    expect(await rowOf(id)).toBeUndefined()
    expect(log).toHaveBeenCalled()
    expect(JSON.stringify(log.mock.calls)).not.toContain('secret bucket detail')
    log.mockRestore()
  })
})

describe('feed wire', () => {
  it('carries the images of each post in order, in one page, and none for a post without', async () => {
    const a = await ready(me.userId)
    const b = await ready(me.userId)
    const withImages = await server().create(me, { type: 'image', images: [img(b), img(a, 'second')] })
    const plain = await server().create(me, { type: 'text', caption: 'plain' })
    const page = await server().feed(me, { tab: 'everyone', filter: 'all', limit: 10 })
    const byId = Object.fromEntries(page.items.map((p) => [p.id, p]))
    expect((byId[withImages.id] as { images: { mediaId: string; alt?: string }[] }).images.map((i) => i.mediaId)).toEqual([b, a])
    expect('images' in byId[plain.id]!).toBe(false)
    const mine = await server().byAuthor(me, me.userId, { limit: 10 })
    expect(mine.items.find((p) => p.id === withImages.id)).toMatchObject({ images: [{ mediaId: b }, { mediaId: a, alt: 'second' }] })
  })
})

describe('locks and storage (IM.10 review)', () => {
  /** Waits until some backend of the test database is blocked on a lock. */
  async function waitForLockWait(): Promise<void> {
    for (let i = 0; i < 100; i++) {
      const { rows } = await handle.db.$client.query(`select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`)
      if (rows.length > 0) return
      await new Promise((r) => setTimeout(r, 50))
    }
    throw new Error('nothing waited for a lock')
  }

  it('an edit that removes X and adds W does not deadlock with a request that locks [W, X] in id order', async () => {
    const w = await ready(me.userId) // created first, so W sorts before X
    const x = await ready(me.userId)
    const post = await server().create(me, { type: 'image', images: [img(x)] })
    let edit!: Promise<PromiseSettledResult<unknown>>
    // Tab 2: holds W, then asks for X (the order attachMedia locks in), then commits.
    await handle.db.transaction(async (tx) => {
      await tx.execute(sql`select id from media where id = ${w} for update`)
      // Tab 1: removes X, adds W. It must not hold X while it waits for W.
      edit = Promise.allSettled([server().update(me, post.id, { images: [img(w)] })]).then(([r]) => r!)
      await waitForLockWait()
      await tx.execute(sql`select id from media where id = ${x} for update`) // a deadlock error here (40P01) is the bug
    })
    const result = { edit: await edit }
    expect(result.edit.status).toBe('fulfilled')
    expect(await listOf(post.id)).toEqual([{ mediaId: w, alt: null }])
  })

  it('a delete of a post with images locks the rows in id order too', async () => {
    const a = await ready(me.userId)
    const b = await ready(me.userId)
    const post = await server().create(me, { type: 'image', images: [img(b), img(a)] })
    let removal!: Promise<PromiseSettledResult<unknown>>
    await handle.db.transaction(async (tx) => {
      await tx.execute(sql`select id from media where id = ${a} for update`) // sorts first
      removal = Promise.allSettled([server().remove(me, post.id)]).then(([r]) => r!)
      await waitForLockWait()
      await tx.execute(sql`select id from media where id = ${b} for update`)
    })
    const outcome = await removal
    expect(outcome.status).toBe('fulfilled')
    expect(await rowOf(a)).toBeUndefined()
  })

  it('does not lock other people\'s media rows when it attaches', async () => {
    const other = await makeUser(handle.db, { handle: 'ben' })
    const theirs = await ready(other.id)
    const mine = await ready(me.userId)
    await handle.db.transaction(async (tx) => {
      await tx.execute(sql`select id from media where id = ${theirs} for update`)
      // Asking for someone else's id next to mine must not wait for their lock: it is refused as invalid at once.
      await expect(server().create(me, { type: 'image', images: [img(mine), img(theirs)] })).rejects.toMatchObject({ code: 'invalid' })
    })
  })

  it('answers a retryable conflict when a lock on the image is held for more than 3 s', async () => {
    const id = await ready(me.userId)
    await handle.db.transaction(async (tx) => {
      await tx.execute(sql`select id from media where id = ${id} for update`)
      await expect(server().create(me, { type: 'image', images: [img(id)] })).rejects.toMatchObject({ code: 'conflict' })
    })
    expect(await handle.db.select().from(posts)).toHaveLength(0)
    // the lock is gone: the same request works, so the 3 s limit did not outlive the failed transaction
    await expect(server().create(me, { type: 'image', images: [img(id)] })).resolves.toMatchObject({ type: 'image' })
  }, 20_000)

  it('refuses to attach when no storage is configured (uploads_paused), and still deletes posts without it', async () => {
    const id = await ready(me.userId)
    const bare = createPostsServer(handle.db)
    await expect(bare.create(me, { type: 'image', images: [img(id)] })).rejects.toMatchObject({ code: 'conflict', reason: 'uploads_paused' })
    expect(await handle.db.select().from(posts)).toHaveLength(0)
    expect((await rowOf(id))!.attachedAt).toBeNull()
    const plain = await bare.create(me, { type: 'text', caption: 'no images' })
    await expect(bare.update(me, plain.id, { caption: 'edited' })).resolves.toBeDefined()
    const post = await server().create(me, { type: 'image', images: [img(id)] })
    await expect(bare.update(me, post.id, { images: [img(await ready(me.userId))] })).rejects.toMatchObject({ reason: 'uploads_paused' })
    await expect(bare.remove(me, post.id)).resolves.toBeUndefined()
    expect(await rowOf(id)).toBeUndefined()
  })

  it('asks for the store only when there is something to tag or delete', async () => {
    const asked = vi.fn(() => blobs)
    const counting = createPostsServer(handle.db, { blobs: asked })
    const post = await counting.create(me, { type: 'text', caption: 'hi' })
    await counting.update(me, post.id, { caption: 'hi again' })
    await counting.remove(me, post.id)
    const withImages = await counting.create(me, { type: 'image', images: [img(await ready(me.userId))] })
    expect(asked).toHaveBeenCalledTimes(1) // the tag
    await counting.update(me, withImages.id, { caption: 'caption only' })
    expect(asked).toHaveBeenCalledTimes(1)
  })
})
