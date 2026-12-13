// `npm run media:orphans` (PLAN IM.11; IM-spec §3), against a real database and a MemoryBlobStore. No AWS. The file is named
// `db-*` so the `db` Vitest project picks it up (vitest.config.ts: `scripts/db-*.test.ts`).
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { media, postImages, profiles, user } from '../api/_db/schema.ts'
import { createTestDb, resetTestDb } from '../api/_test/db.ts'
import { makePost, makeUser } from '../api/_test/factories.ts'
import { MemoryBlobStore } from '../api/_test/memory-blob-store.ts'
// @ts-expect-error plain .mjs without declarations
import { idOfKey, parseArgs, resolveStorage, runOrphans, scanOrphans } from './media-orphans.mjs'

type Handle = Awaited<ReturnType<typeof createTestDb>>
let handle: Handle
beforeAll(async () => {
  handle = await createTestDb()
})
afterAll(async () => {
  await handle.drop()
})
beforeEach(async () => {
  await resetTestDb(handle)
})

const HOUR = 3_600_000
const NOW = new Date('2026-12-13T12:00:00Z')
const bytes = (n: number) => new Uint8Array(n).fill(7)
const ago = (hours: number) => new Date(NOW.getTime() - hours * HOUR)

async function row(ownerId: string, id: string, o: { status?: 'pending' | 'ready'; createdAt?: Date; attachedAt?: Date | null; bytes?: number } = {}) {
  await handle.db.insert(media).values({
    id,
    ownerId,
    kind: 'post',
    mime: 'image/webp',
    width: 100,
    height: 100,
    bytes: o.bytes ?? 10,
    status: o.status ?? 'ready',
    createdAt: o.createdAt ?? ago(1),
    attachedAt: o.attachedAt === undefined ? ago(1) : o.attachedAt,
  })
}

async function run(blobs: MemoryBlobStore, remove = false) {
  const lines: string[] = []
  const result = await runOrphans({ db: handle.db, blobs, remove, now: NOW, log: (line: string) => lines.push(line) })
  return { lines, result }
}

describe('media:orphans', () => {
  it('2 rows + 4 objects (1 stray original, 1 stray thumb): the dry run lists exactly 2 and deletes nothing; --delete removes them', async () => {
    const owner = await makeUser(handle.db)
    await row(owner.id, 'keep-a')
    await row(owner.id, 'keep-b')
    const blobs = new MemoryBlobStore()
    await blobs.put('media/keep-a', bytes(10), 'image/webp', 'attached')
    await blobs.put('media/keep-b', bytes(10), 'image/webp', 'attached')
    await blobs.put('media/stray-original', bytes(30), 'image/webp', 'attached')
    await blobs.put('thumbs/stray-thumb.webp', bytes(5), 'image/webp', 'attached')
    const before = blobs.keys()

    const dry = await run(blobs)
    expect(dry.lines.filter((l) => l.startsWith('orphan '))).toEqual(['orphan media/stray-original 30', 'orphan thumbs/stray-thumb.webp 5'])
    expect(dry.lines.some((l) => l.startsWith('stale '))).toBe(false)
    expect(dry.lines).toContain('Total: 2 orphan objects (35 bytes), 0 stale rows (0 bytes).')
    expect(dry.result).toMatchObject({ orphans: 2, stale: 0, deleted: false })
    expect(blobs.keys()).toEqual(before)

    const real = await run(blobs, true)
    expect(real.result).toMatchObject({ orphans: 2, deleted: true })
    expect(blobs.keys()).toEqual(['media/keep-a', 'media/keep-b'])
    expect(await handle.db.select({ id: media.id }).from(media)).toHaveLength(2)

    const again = await run(blobs)
    expect(again.lines.filter((l) => l.startsWith('orphan '))).toEqual([])
  })

  it('a pending row\'s uploads/ object is never listed; a stray uploads/ object with no row is an orphan', async () => {
    const owner = await makeUser(handle.db)
    await row(owner.id, 'pending-1', { status: 'pending', attachedAt: null, createdAt: ago(1) })
    const blobs = new MemoryBlobStore()
    await blobs.put('uploads/pending-1', bytes(12), 'image/webp', 'unattached')
    await blobs.put('uploads/stray', bytes(8), 'image/webp', 'unattached')

    const dry = await run(blobs)
    expect(dry.lines.filter((l) => l.startsWith('orphan '))).toEqual(['orphan uploads/stray 8'])
    await run(blobs, true)
    expect(blobs.keys()).toEqual(['uploads/pending-1'])
  })

  it('a thumbnail of a missing row is an orphan; a thumbnail of an existing row is not', async () => {
    const owner = await makeUser(handle.db)
    await row(owner.id, 'present')
    const blobs = new MemoryBlobStore()
    await blobs.put('thumbs/present.webp', bytes(3), 'image/webp', 'attached')
    await blobs.put('thumbs/gone.webp', bytes(4), 'image/webp', 'attached')
    const found = await scanOrphans({ db: handle.db, blobs, now: NOW })
    expect(found.orphans).toEqual([{ key: 'thumbs/gone.webp', bytes: 4 }])
  })

  it('a 25 h unattached row with an attached object is listed as stale and removed with its objects; a 23 h one is not', async () => {
    const owner = await makeUser(handle.db)
    await row(owner.id, 'old', { attachedAt: null, createdAt: ago(25), bytes: 111 })
    await row(owner.id, 'young', { attachedAt: null, createdAt: ago(23), bytes: 222 })
    await row(owner.id, 'old-pending', { status: 'pending', attachedAt: null, createdAt: ago(30), bytes: 333 })
    const blobs = new MemoryBlobStore()
    for (const id of ['old', 'young']) {
      await blobs.put(`media/${id}`, bytes(20), 'image/webp', 'attached')
      await blobs.put(`thumbs/${id}.webp`, bytes(5), 'image/webp', 'attached')
    }
    await blobs.put('uploads/old-pending', bytes(9), 'image/webp', 'attached')

    const dry = await run(blobs)
    expect(dry.lines.filter((l) => l.startsWith('stale '))).toEqual(['stale old 111', 'stale old-pending 333'])
    expect(dry.lines.filter((l) => l.startsWith('orphan '))).toEqual([])
    expect(dry.lines).toContain('Total: 0 orphan objects (0 bytes), 2 stale rows (444 bytes).')
    expect(blobs.keys()).toHaveLength(5)
    expect(await handle.db.select({ id: media.id }).from(media)).toHaveLength(3)

    await run(blobs, true)
    expect(blobs.keys()).toEqual(['media/young', 'thumbs/young.webp'])
    expect((await handle.db.select({ id: media.id }).from(media)).map((r) => r.id)).toEqual(['young'])
  })

  it('an unattached-looking row that a post image or an avatar uses is not stale', async () => {
    const owner = await makeUser(handle.db)
    const post = await makePost(handle.db, owner.id)
    await row(owner.id, 'in-post', { attachedAt: null, createdAt: ago(48) })
    await handle.db.insert(postImages).values({ postId: post.id, mediaId: 'in-post', position: 0 })
    await row(owner.id, 'avatar', { attachedAt: null, createdAt: ago(48) })
    await handle.db.update(profiles).set({ avatarMediaId: 'avatar' }).where(eq(profiles.userId, owner.id))
    const blobs = new MemoryBlobStore()
    await blobs.put('media/in-post', bytes(1), 'image/webp', 'attached')

    const found = await scanOrphans({ db: handle.db, blobs, now: NOW })
    expect(found.stale).toEqual([])
    await run(blobs, true)
    expect(blobs.keys()).toEqual(['media/in-post'])
    expect(await handle.db.select({ id: media.id }).from(media)).toHaveLength(2)
  })

  it('finds the objects left behind when an account is deleted (the rows cascade, the objects do not)', async () => {
    const owner = await makeUser(handle.db)
    await row(owner.id, 'of-owner')
    const blobs = new MemoryBlobStore()
    await blobs.put('media/of-owner', bytes(40), 'image/webp', 'attached')
    await blobs.put('thumbs/of-owner.webp', bytes(6), 'image/webp', 'attached')
    await handle.db.delete(user).where(eq(user.id, owner.id))
    const found = await scanOrphans({ db: handle.db, blobs, now: NOW })
    expect(found.orphans.map((o: { key: string }) => o.key)).toEqual(['media/of-owner', 'thumbs/of-owner.webp'])
  })

  it('reads every page of the listing', async () => {
    const blobs = new MemoryBlobStore({ pageSize: 2 })
    for (let i = 0; i < 5; i++) await blobs.put(`media/stray-${i}`, bytes(i + 1), 'image/webp', 'attached')
    const owner = await makeUser(handle.db)
    await row(owner.id, 'stray-2')
    const found = await scanOrphans({ db: handle.db, blobs, now: NOW })
    expect(found.orphans.map((o: { key: string }) => o.key)).toEqual(['media/stray-0', 'media/stray-1', 'media/stray-3', 'media/stray-4'])
  })

  it('prints no "Dry run" hint and no lines when there is nothing to do', async () => {
    const { lines } = await run(new MemoryBlobStore())
    expect(lines).toEqual(['Total: 0 orphan objects (0 bytes), 0 stale rows (0 bytes).'])
  })
})

describe('media:orphans arguments and bucket', () => {
  const env = { AWS_REGION: 'eu-north-1', S3_BUCKET: 'promptpit-k7q2x-dev', AWS_ACCESS_KEY_ID: 'AKIAEXAMPLE', AWS_SECRET_ACCESS_KEY: 'sekret-value' }

  it('is a dry run unless --delete is given, and refuses other flags', () => {
    expect(parseArgs([])).toEqual({ remove: false, remote: false })
    expect(parseArgs(['--delete', '--remote'])).toEqual({ remove: true, remote: true })
    expect(() => parseArgs(['--force'])).toThrow('--force')
  })

  it('a local run needs a -dev or -test bucket and --remote needs another one', () => {
    expect(resolveStorage([], env)).toMatchObject({ region: 'eu-north-1', bucket: 'promptpit-k7q2x-dev' })
    expect(() => resolveStorage([], { ...env, S3_BUCKET: 'promptpit-k7q2x' })).toThrow('-dev or -test')
    expect(() => resolveStorage(['--remote'], env)).toThrow('production bucket')
    expect(resolveStorage(['--remote'], { ...env, S3_BUCKET: 'promptpit-k7q2x' }).bucket).toBe('promptpit-k7q2x')
  })

  it('names a missing variable and never prints a value', () => {
    let message = ''
    try {
      resolveStorage([], { ...env, AWS_ACCESS_KEY_ID: undefined })
    } catch (e) {
      message = (e as Error).message
    }
    expect(message).toContain('AWS_ACCESS_KEY_ID')
    expect(message).not.toContain('sekret-value')
    for (const bad of [{ ...env, S3_BUCKET: 'promptpit-k7q2x' }, { ...env }]) {
      try {
        resolveStorage(['--remote'], bad)
      } catch (e) {
        expect((e as Error).message).not.toMatch(/sekret-value|AKIAEXAMPLE/)
      }
    }
  })

  it('takes the media id from each key shape', () => {
    expect(idOfKey('uploads/abc-1')).toBe('abc-1')
    expect(idOfKey('media/abc-1')).toBe('abc-1')
    expect(idOfKey('thumbs/abc-1.webp')).toBe('abc-1')
  })
})
