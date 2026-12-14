// `npm run media:export` (PLAN IM.25; IM-spec Constraints), against a real database and in-memory / database stores. No AWS.
// The file is named `db-*` so the `db` Vitest project picks it up (vitest.config.ts: `scripts/db-*.test.ts`).
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { DbBlobStore } from '../api/_lib/db-blob-store.ts'
import { media, mediaBlobs } from '../api/_db/schema.ts'
import { createTestDb, resetTestDb } from '../api/_test/db.ts'
import { makeUser } from '../api/_test/factories.ts'
import { MemoryBlobStore } from '../api/_test/memory-blob-store.ts'
// @ts-expect-error plain .mjs without declarations
import { DEFAULT_MAX_BYTES, parseArgs, resolveEnvironment, runExport } from './media-export.mjs'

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

const bytes = (n: number, fill = 7) => new Uint8Array(n).fill(fill)

async function row(ownerId: string, id: string, o: { status?: 'pending' | 'ready'; thumb?: 'unknown' | 'ready' | 'none'; attached?: boolean; bytes: number }) {
  await handle.db.insert(media).values({
    id,
    ownerId,
    kind: 'post',
    mime: 'image/webp',
    width: 100,
    height: 100,
    bytes: o.bytes,
    status: o.status ?? 'ready',
    thumb: o.thumb ?? 'none',
    attachedAt: o.attached === false ? null : new Date(),
  })
}

/** 3 ready media rows (a and b with thumbnails, c without; c is not attached) and their objects in `from`. */
async function seed(from: MemoryBlobStore) {
  const owner = await makeUser(handle.db)
  await row(owner.id, 'a', { bytes: 100, thumb: 'ready' })
  await row(owner.id, 'b', { bytes: 200, thumb: 'ready' })
  await row(owner.id, 'c', { bytes: 300, attached: false })
  await from.put('media/a', bytes(100, 1), 'image/webp', 'attached')
  await from.put('media/b', bytes(200, 2), 'image/gif', 'attached')
  await from.put('media/c', bytes(300, 3), 'image/webp', 'unattached')
  await from.put('thumbs/a.webp', bytes(10, 4), 'image/webp', 'attached')
  await from.put('thumbs/b.webp', bytes(20, 5), 'image/webp', 'attached')
  return owner
}

async function run(from: MemoryBlobStore, to: MemoryBlobStore | DbBlobStore, o: { dryRun?: boolean; maxBytes?: number } = {}) {
  const lines: string[] = []
  const result = await runExport({ db: handle.db, from, to, dryRun: o.dryRun ?? false, maxBytes: o.maxBytes ?? DEFAULT_MAX_BYTES, log: (line: string) => lines.push(line) })
  return { lines, result }
}

const dbStore = () => new DbBlobStore({ db: () => handle.db, secret: 'x'.repeat(32) })

describe('media:export', () => {
  it('3 media + 2 thumbs are copied exactly (bytes, type, state) into a second store, and the check passes', async () => {
    const from = new MemoryBlobStore()
    await seed(from)
    const to = new MemoryBlobStore()
    const { result, lines } = await run(from, to)
    expect(result).toMatchObject({ copied: 5, present: 0, ok: true })
    expect(to.keys()).toEqual(['media/a', 'media/b', 'media/c', 'thumbs/a.webp', 'thumbs/b.webp'])
    for (const key of to.keys()) {
      const a = await from.read(key)
      const b = await to.read(key)
      expect(Buffer.from(b!.body).equals(Buffer.from(a!.body))).toBe(true)
      expect(b!.contentType).toBe(a!.contentType)
    }
    expect(to.stateOf('media/a')).toBe('attached')
    expect(to.stateOf('thumbs/b.webp')).toBe('attached')
    expect(to.stateOf('media/c')).toBe('unattached')
    expect(lines.join('\n')).toContain('OK')
    // the source is untouched
    expect(from.keys()).toHaveLength(5)
  })

  it('copies into the database store (media_blobs) with the state column', async () => {
    const from = new MemoryBlobStore()
    await seed(from)
    const { result } = await run(from, dbStore())
    expect(result).toMatchObject({ copied: 5, ok: true })
    const stored = await handle.db.select({ key: mediaBlobs.key, state: mediaBlobs.state, type: mediaBlobs.contentType }).from(mediaBlobs).orderBy(mediaBlobs.key)
    expect(stored).toEqual([
      { key: 'media/a', state: 'attached', type: 'image/webp' },
      { key: 'media/b', state: 'attached', type: 'image/gif' },
      { key: 'media/c', state: 'unattached', type: 'image/webp' },
      { key: 'thumbs/a.webp', state: 'attached', type: 'image/webp' },
      { key: 'thumbs/b.webp', state: 'attached', type: 'image/webp' },
    ])
    const back = await dbStore().read('media/b')
    expect(Buffer.from(back!.body).equals(Buffer.from(bytes(200, 2)))).toBe(true)
  })

  it('a second run copies 0 (resumable) and a half-done target is completed', async () => {
    const from = new MemoryBlobStore()
    await seed(from)
    const to = new MemoryBlobStore()
    await run(from, to)
    const again = await run(from, to)
    expect(again.result).toMatchObject({ copied: 0, present: 5, ok: true })

    await to.delete(['media/b', 'thumbs/a.webp'])
    const resumed = await run(from, to)
    expect(resumed.result).toMatchObject({ copied: 2, present: 3, ok: true })
    expect(to.keys()).toHaveLength(5)
  })

  it('a present key with other bytes is copied again', async () => {
    const from = new MemoryBlobStore()
    await seed(from)
    const to = new MemoryBlobStore()
    await to.put('media/a', bytes(99), 'image/webp', 'attached')
    const { result } = await run(from, to)
    expect(result).toMatchObject({ copied: 5, present: 0, ok: true })
    expect((await to.read('media/a'))!.body).toHaveLength(100)
  })

  it('a target that is corrupted after the copy fails the check (exit code 1 in the CLI)', async () => {
    const from = new MemoryBlobStore()
    await seed(from)
    const to = new MemoryBlobStore()
    await run(from, to)
    await to.put('media/b', bytes(5), 'image/gif', 'attached')
    await to.delete(['thumbs/a.webp'])
    // a second run repairs it ...
    const repaired = await run(from, to)
    expect(repaired.result.ok).toBe(true)

    // ... and a store that silently drops a write is caught by the final check
    class Lossy extends MemoryBlobStore {
      override async put(key: string, body: Uint8Array, contentType: string, state: 'attached' | 'unattached') {
        await super.put(key, key === 'media/b' ? body.slice(0, 5) : body, contentType, state)
      }
    }
    const lossy = new Lossy()
    const { result, lines } = await run(from, lossy)
    expect(result.ok).toBe(false)
    expect(result.problems.join('\n')).toContain('media/b')
    expect(lines.join('\n')).toContain('FAILED')
  })

  it('a row whose object is missing from the source fails the check', async () => {
    const from = new MemoryBlobStore()
    await seed(from)
    await from.delete(['media/c'])
    const to = new MemoryBlobStore()
    const { result } = await run(from, to)
    expect(result.ok).toBe(false)
    expect(result.problems.join('\n')).toContain('media/c')
  })

  it('refuses when sum(bytes) is over --max-bytes and writes nothing', async () => {
    const from = new MemoryBlobStore()
    await seed(from) // 600 bytes in rows
    const to = new MemoryBlobStore()
    await expect(run(from, to, { maxBytes: 599 })).rejects.toThrow('--max-bytes')
    expect(to.keys()).toEqual([])
    expect((await run(from, to, { maxBytes: 700 })).result.ok).toBe(true)
  })

  it('the default limit is 700 MB', () => {
    expect(DEFAULT_MAX_BYTES).toBe(700 * 1024 * 1024)
  })

  it('--dry-run lists what it would copy and writes nothing', async () => {
    const from = new MemoryBlobStore()
    await seed(from)
    const to = new MemoryBlobStore()
    await to.put('media/a', bytes(100, 1), 'image/webp', 'attached')
    const { result, lines } = await run(from, to, { dryRun: true })
    expect(result).toMatchObject({ copied: 0, wouldCopy: 4, present: 1, dryRun: true })
    expect(to.keys()).toEqual(['media/a'])
    expect(lines.join('\n')).toContain('Dry run')
  })

  it('objects with no ready media row are not copied (pending rows, strays, other databases)', async () => {
    const from = new MemoryBlobStore()
    const owner = await seed(from)
    await row(owner.id, 'p', { status: 'pending', bytes: 50, attached: false })
    await from.put('media/p', bytes(50), 'image/webp', 'unattached')
    await from.put('media/stray', bytes(40), 'image/webp', 'attached')
    await from.put('thumbs/stray.webp', bytes(4), 'image/webp', 'attached')
    await from.put('uploads/p', bytes(50), 'image/webp', 'unattached')
    const to = new MemoryBlobStore()
    const { result } = await run(from, to)
    expect(result).toMatchObject({ copied: 5, unowned: 3, ok: true })
    expect(to.keys()).toEqual(['media/a', 'media/b', 'media/c', 'thumbs/a.webp', 'thumbs/b.webp'])
  })

  it('a present key is re-tagged attached when its row became attached since the first run', async () => {
    const from = new MemoryBlobStore()
    await seed(from)
    const to = new MemoryBlobStore()
    await run(from, to)
    expect(to.stateOf('media/c')).toBe('unattached')
    await handle.db.update(media).set({ attachedAt: new Date() }).where(eq(media.id, 'c'))
    await run(from, to)
    expect(to.stateOf('media/c')).toBe('attached')
  })
})

describe('media:export arguments and environment', () => {
  it('needs --from and --to, two different stores, and a sane --max-bytes', () => {
    expect(parseArgs(['--from', 's3', '--to', 'db'])).toEqual({ from: 's3', to: 'db', remote: false, dryRun: false, maxBytes: DEFAULT_MAX_BYTES })
    expect(parseArgs(['--from=s3', '--to=db', '--remote', '--dry-run', '--max-bytes', '1000'])).toEqual({ from: 's3', to: 'db', remote: true, dryRun: true, maxBytes: 1000 })
    expect(() => parseArgs([])).toThrow('--from')
    expect(() => parseArgs(['--from', 's3'])).toThrow('--to')
    expect(() => parseArgs(['--from', 's3', '--to', 's3'])).toThrow('different')
    expect(() => parseArgs(['--from', 'gcs', '--to', 'db'])).toThrow('s3')
    expect(() => parseArgs(['--from', 's3', '--to', 'db', '--max-bytes', '0'])).toThrow('--max-bytes')
    expect(() => parseArgs(['--from', 's3', '--to', 'db', '--max-bytes', 'lots'])).toThrow('--max-bytes')
    expect(() => parseArgs(['--from', 's3', '--to', 'db', '--delete'])).toThrow('Unknown argument --delete')
  })

  it('S3 settings follow the media:orphans rules (-dev/-test bucket locally, production bucket with --remote)', () => {
    const env = { AWS_REGION: 'eu-north-1', S3_BUCKET: 'promptpit-k7q2x-dev', AWS_ACCESS_KEY_ID: 'AKIA', AWS_SECRET_ACCESS_KEY: 'sekrit', BLOB_STORE: 'db' }
    const local = resolveEnvironment({ from: 's3', to: 'db', remote: false }, env)
    expect(local.s3).toMatchObject({ bucket: 'promptpit-k7q2x-dev' })
    expect(() => resolveEnvironment({ from: 's3', to: 'db', remote: true }, env)).toThrow('production bucket')
    expect(() => resolveEnvironment({ from: 's3', to: 'db', remote: false }, { ...env, S3_BUCKET: 'promptpit-k7q2x' })).toThrow('-dev or -test')
    expect(() => resolveEnvironment({ from: 's3', to: 'db', remote: false }, { ...env, AWS_SECRET_ACCESS_KEY: '' })).toThrow('AWS_SECRET_ACCESS_KEY is not set')
    try {
      resolveEnvironment({ from: 's3', to: 'db', remote: false }, { ...env, AWS_SECRET_ACCESS_KEY: '' })
    } catch (error) {
      expect(String(error)).not.toContain('sekrit')
    }
  })
})
