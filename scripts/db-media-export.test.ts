// `npm run media:export` (PLAN IM.25; IM-spec Constraints), against a real database and in-memory / database stores. No AWS.
// The file is named `db-*` so the `db` Vitest project picks it up (vitest.config.ts: `scripts/db-*.test.ts`).
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { DbBlobStore } from '../api/_lib/db-blob-store.ts'
import { media, mediaBlobs } from '../api/_db/schema.ts'
import { createTestDb, resetTestDb } from '../api/_test/db.ts'
import { makeUser } from '../api/_test/factories.ts'
import { MemoryBlobStore } from '../api/_test/memory-blob-store.ts'
import { DB_STORE_TOTAL_CAP } from '../shared/rules/media.ts'
// @ts-expect-error plain .mjs without declarations
import { cli, DEFAULT_MAX_BYTES, parseArgs, resolveEnvironment, runExport } from './media-export.mjs'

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

  it('the default limit is 700 MB, and the database store limit for --to db', () => {
    expect(DEFAULT_MAX_BYTES).toBe(700 * 1024 * 1024)
    expect(parseArgs(['--from', 's3', '--to', 'db']).maxBytes).toBeLessThan(DEFAULT_MAX_BYTES)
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

describe('media:export content, switch window and CLI', () => {
  it('a target key with the same size but other bytes is copied again, in either kind of target store', async () => {
    for (const makeTarget of [() => new MemoryBlobStore(), dbStore]) {
      await resetTestDb(handle)
      const from = new MemoryBlobStore()
      await seed(from)
      const to = makeTarget()
      await to.put('media/a', bytes(100, 9), 'image/webp', 'attached') // 100 bytes like the source, other content
      const { result } = await run(from, to)
      expect(result).toMatchObject({ copied: 5, present: 0, ok: true })
      expect(Buffer.from((await to.read('media/a'))!.body).equals(Buffer.from(bytes(100, 1)))).toBe(true)
    }
  })

  it('a store that changes bytes without changing their number fails the check', async () => {
    class Lossy extends MemoryBlobStore {
      override async put(key: string, body: Uint8Array, contentType: string, state: 'attached' | 'unattached') {
        await super.put(key, key === 'media/b' ? bytes(body.length, 99) : body, contentType, state)
      }
    }
    const from = new MemoryBlobStore()
    await seed(from)
    const { result } = await run(from, new Lossy())
    expect(result.ok).toBe(false)
    expect(result.problems.join('\n')).toContain('media/b has the same size but other bytes')
  })

  it('after the switch: rows served by the target, objects only in the target, and an object the source lacks are all fine; a second export says OK', async () => {
    const from = new MemoryBlobStore()
    const owner = await seed(from)
    const to = new MemoryBlobStore()
    expect((await run(from, to)).result.ok).toBe(true)
    // After the switch: a new picture is uploaded to the target only, and the bucket is emptied.
    await row(owner.id, 'd', { bytes: 50, thumb: 'ready' })
    await to.put('media/d', bytes(50, 6), 'image/webp', 'attached')
    await to.put('thumbs/d.webp', bytes(5, 6), 'image/webp', 'attached')
    await from.delete(['media/a', 'thumbs/a.webp'])
    const { result } = await run(from, to)
    expect(result).toMatchObject({ ok: true, copied: 0, present: 3 })
    // an emptied bucket is fine too
    await from.delete(from.keys())
    expect((await run(from, to)).result.ok).toBe(true)
  })

  it('a ready row whose object is in neither store is a problem', async () => {
    const from = new MemoryBlobStore()
    await seed(from)
    const to = new MemoryBlobStore()
    await run(from, to)
    await from.delete(['media/b'])
    await to.delete(['media/b'])
    const { result } = await run(from, to)
    expect(result.ok).toBe(false)
    expect(result.problems.join('\n')).toContain('media/b: the row is ready, the target has no object and neither has the source')
  })

  it('a row with a ready thumbnail that the target lacks is a problem', async () => {
    const from = new MemoryBlobStore()
    await seed(from)
    await from.delete(['thumbs/a.webp'])
    const { result } = await run(from, new MemoryBlobStore())
    expect(result.ok).toBe(false)
    expect(result.problems.join('\n')).toContain('thumbs/a.webp: the row has a thumbnail, the target has none')
  })

  it('exports from the database store: bytes, type and state arrive', async () => {
    const source = dbStore()
    const owner = await makeUser(handle.db)
    await row(owner.id, 'x', { bytes: 30, thumb: 'ready' })
    await row(owner.id, 'y', { bytes: 40, attached: false })
    await source.put('media/x', bytes(30, 1), 'image/gif', 'attached')
    await source.put('thumbs/x.webp', bytes(3, 2), 'image/webp', 'attached')
    await source.put('media/y', bytes(40, 3), 'image/webp', 'unattached')
    const to = new MemoryBlobStore()
    const lines: string[] = []
    const result = await runExport({ db: handle.db, from: source, to, dryRun: false, maxBytes: DEFAULT_MAX_BYTES, log: (l: string) => lines.push(l) })
    expect(result).toMatchObject({ copied: 3, ok: true })
    const x = await to.read('media/x')
    expect(x!.contentType).toBe('image/gif')
    expect(Buffer.from(x!.body).equals(Buffer.from(bytes(30, 1)))).toBe(true)
    expect(to.stateOf('media/x')).toBe('attached')
    expect(to.stateOf('thumbs/x.webp')).toBe('attached')
    expect(to.stateOf('media/y')).toBe('unattached')
  })

  it('an empty content type from the source falls back to the row mime (thumbnails: image/webp)', async () => {
    const from = new MemoryBlobStore()
    await seed(from)
    await from.put('media/b', bytes(200, 2), '', 'attached')
    await from.put('thumbs/b.webp', bytes(20, 5), '', 'attached')
    const to = new MemoryBlobStore()
    await run(from, to)
    expect((await to.read('media/b'))!.contentType).toBe('image/webp')
    expect((await to.read('thumbs/b.webp'))!.contentType).toBe('image/webp')
  })

  it('a dry run reports the re-tags it would do and leaves the target state alone', async () => {
    const from = new MemoryBlobStore()
    await seed(from)
    const to = new MemoryBlobStore()
    await run(from, to)
    expect(to.stateOf('media/c')).toBe('unattached')
    await handle.db.update(media).set({ attachedAt: new Date() }).where(eq(media.id, 'c'))
    const { result, lines } = await run(from, to, { dryRun: true })
    expect(result).toMatchObject({ copied: 0, wouldCopy: 0, wouldRetag: 5, ok: true })
    expect(lines.join('\n')).toContain('5 would be re-tagged attached')
    expect(to.stateOf('media/c')).toBe('unattached')
  })

  it('logs "and N more" when more than 10 problems are capped', async () => {
    const from = new MemoryBlobStore()
    const owner = await makeUser(handle.db)
    for (let i = 0; i < 13; i++) await row(owner.id, `r${String(i).padStart(2, '0')}`, { bytes: 10 })
    const { result, lines } = await run(from, new MemoryBlobStore())
    expect(result.ok).toBe(false)
    expect(lines.filter((l) => l.startsWith('problem: '))).toHaveLength(10)
    expect(lines).toContain('and 4 more') // 13 rows without objects, plus the bytes line
  })

  describe('cli', () => {
    const connectTo = (from: MemoryBlobStore, to: MemoryBlobStore) => async () => ({ db: handle.db, from, to })
    const quiet = { log: () => {}, error: () => {} }

    it('returns 0 after a copy whose check passes', async () => {
      const from = new MemoryBlobStore()
      await seed(from)
      const to = new MemoryBlobStore()
      expect(await cli(['--from', 's3', '--to', 'db'], {}, { connect: connectTo(from, to), ...quiet })).toBe(0)
      expect(to.keys()).toHaveLength(5)
    })

    it('returns 1 and copies nothing when the size guard refuses', async () => {
      const from = new MemoryBlobStore()
      await seed(from)
      const to = new MemoryBlobStore()
      const errors: string[] = []
      const code = await cli(['--from', 's3', '--to', 'db', '--max-bytes', '10'], {}, { connect: connectTo(from, to), log: () => {}, error: (m: string) => errors.push(m) })
      expect(code).toBe(1)
      expect(errors.join('\n')).toContain('--max-bytes')
      expect(to.keys()).toEqual([])
    })

    it('returns 1 when the final check fails', async () => {
      class Lossy extends MemoryBlobStore {
        override async put(key: string, body: Uint8Array, contentType: string, state: 'attached' | 'unattached') {
          await super.put(key, body.slice(0, 1), contentType, state)
        }
      }
      const from = new MemoryBlobStore()
      await seed(from)
      expect(await cli(['--from', 's3', '--to', 'db'], {}, { connect: connectTo(from, new Lossy()), ...quiet })).toBe(1)
    })

    it('returns 1 for a bad argument, without opening anything', async () => {
      let opened = false
      const connect = async () => {
        opened = true
        return { db: handle.db, from: new MemoryBlobStore(), to: new MemoryBlobStore() }
      }
      expect(await cli(['--from', 's3'], {}, { connect, ...quiet })).toBe(1)
      expect(opened).toBe(false)
    })
  })
})

describe('media:export arguments and environment', () => {
  it('needs --from and --to, two different stores, and a sane --max-bytes', () => {
    expect(parseArgs(['--from', 's3', '--to', 'db'])).toEqual({ from: 's3', to: 'db', remote: false, dryRun: false, maxBytes: DB_STORE_TOTAL_CAP })
    expect(parseArgs(['--from', 'db', '--to', 's3']).maxBytes).toBe(DEFAULT_MAX_BYTES)
    expect(parseArgs(['--from=s3', '--to=db', '--remote', '--dry-run', '--max-bytes', '1000'])).toEqual({ from: 's3', to: 'db', remote: true, dryRun: true, maxBytes: 1000 })
    expect(parseArgs(['--from', 's3', '--to', 'db', '--max-bytes', String(DB_STORE_TOTAL_CAP)]).maxBytes).toBe(DB_STORE_TOTAL_CAP)
    expect(() => parseArgs(['--from', 's3', '--to', 'db', '--max-bytes', String(DB_STORE_TOTAL_CAP + 1)])).toThrow('0.5 GB')
    expect(parseArgs(['--from', 'db', '--to', 's3', '--max-bytes', String(DB_STORE_TOTAL_CAP + 1)]).maxBytes).toBe(DB_STORE_TOTAL_CAP + 1)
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
    // --remote with the production bucket resolves, and BLOB_STORE=db in the environment does not matter
    expect(resolveEnvironment({ from: 's3', to: 'db', remote: true }, { ...env, S3_BUCKET: 'promptpit-k7q2x' }).s3).toMatchObject({ bucket: 'promptpit-k7q2x', region: 'eu-north-1' })
    expect(resolveEnvironment({ from: 'db', to: 's3', remote: false }, env).s3).toMatchObject({ bucket: 'promptpit-k7q2x-dev' })
    try {
      resolveEnvironment({ from: 's3', to: 'db', remote: false }, { ...env, AWS_SECRET_ACCESS_KEY: '' })
    } catch (error) {
      expect(String(error)).not.toContain('sekrit')
    }
  })
})
