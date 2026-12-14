// `npm run db:seed` and `db:unseed` (PLAN IM.21): their exported steps against a test database and a MemoryBlobStore. The
// scripts' own `main` never runs here (it is guarded), so no test can reach a real database or bucket. The file is named
// `db-*` so the `db` Vitest project picks it up.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestDb, resetTestDb } from '../api/_test/db.ts'
import { MemoryBlobStore } from '../api/_test/memory-blob-store.ts'
import { SEED_MEDIA_FILES } from '../api/_db/seed/index.ts'
// @ts-expect-error plain .mjs without declarations
import { runSeed } from './db-seed.mjs'
// @ts-expect-error plain .mjs without declarations
import { loadTargetEnv, resolveSeedStorage } from './db-storage.mjs'
// @ts-expect-error plain .mjs without declarations
import { runUnseed } from './db-unseed.mjs'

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

const NOW = new Date('2026-12-07T12:00:00.000Z')
const S3 = { AWS_REGION: 'eu-west-1', S3_BUCKET: 'promptpit-x-dev', AWS_ACCESS_KEY_ID: 'AKIATEST', AWS_SECRET_ACCESS_KEY: 'SECRET-VALUE' }
const count = async (table: string) => Number((await handle.db.$client.query(`SELECT count(*) AS n FROM ${table}`)).rows[0].n)

describe('resolveSeedStorage', () => {
  it('answers null when no S3 variable is set: the seed then runs without images', () => {
    expect(resolveSeedStorage([], {})).toBeNull()
    expect(resolveSeedStorage(['--remote'], { BLOB_STORE: 's3' })).toBeNull()
  })

  it('answers the -dev bucket for a local run and the production bucket for --remote', () => {
    expect(resolveSeedStorage([], S3)).toMatchObject({ bucket: 'promptpit-x-dev', region: 'eu-west-1' })
    expect(resolveSeedStorage(['--remote'], { ...S3, S3_BUCKET: 'promptpit-x' })).toMatchObject({ bucket: 'promptpit-x' })
  })

  it('refuses the wrong kind of bucket, so a local run never writes to production and --remote never to -dev', () => {
    expect(() => resolveSeedStorage([], { ...S3, S3_BUCKET: 'promptpit-x' })).toThrow('-dev or -test')
    expect(() => resolveSeedStorage(['--remote'], S3)).toThrow('production bucket')
  })

  it('refuses a partly set group and BLOB_STORE=db, and names only the variable, never a value', () => {
    const { AWS_SECRET_ACCESS_KEY: _secret, ...partial } = S3
    expect(() => resolveSeedStorage([], partial)).toThrow('AWS_SECRET_ACCESS_KEY')
    expect(() => resolveSeedStorage([], { ...S3, BLOB_STORE: 'db' })).toThrow('BLOB_STORE')
    for (const env of [partial, { ...S3, BLOB_STORE: 'db' }, { ...S3, S3_BUCKET: 'promptpit-x' }]) {
      try {
        resolveSeedStorage([], env)
      } catch (error) {
        expect((error as Error).message).not.toMatch(/SECRET-VALUE|AKIATEST/)
      }
    }
  })
})

describe('loadTargetEnv', () => {
  it('reads .env.local (when it exists) for a local run, and only .env.production.local for --remote', () => {
    const loaded: string[] = []
    loadTargetEnv([], (f: string) => loaded.push(f), () => true)
    loadTargetEnv([], (f: string) => loaded.push(f), () => false)
    loadTargetEnv(['--remote'], (f: string) => loaded.push(f), () => false)
    expect(loaded).toEqual(['.env.local', '.env.production.local'])
  })
})

describe('runSeed', () => {
  it('with a store seeds the images, writes the objects and logs the bucket', async () => {
    const blobs = new MemoryBlobStore()
    const lines: string[] = []
    const result = await runSeed({ db: handle.db, blobs, label: 'test database', bucket: 'promptpit-x-test', now: NOW, log: (l: string) => lines.push(l) })
    expect(result.images).toBe(true)
    expect(await count('media')).toBe(SEED_MEDIA_FILES.length)
    expect(blobs.keys()).toHaveLength(SEED_MEDIA_FILES.length * 2)
    expect(lines[0]).toMatch(/^Seeded test database: \d+ new rows\.$/)
    expect(lines.join('\n')).toContain('promptpit-x-test')
    const again: string[] = []
    expect((await runSeed({ db: handle.db, blobs, label: 'test database', now: NOW, log: (l: string) => again.push(l) })).inserted).toBe(0)
    expect(lines.join('\n')).toContain(`This run added ${SEED_MEDIA_FILES.length} image rows.`)
    expect(again.join('\n')).toContain('This run added no image rows.')
  })

  it('without a store seeds the rest, inserts no image row and says why', async () => {
    const lines: string[] = []
    const result = await runSeed({ db: handle.db, blobs: undefined, label: 'test database', now: NOW, log: (l: string) => lines.push(l) })
    expect(result.images).toBe(false)
    expect(await count('media')).toBe(0)
    expect(await count('posts')).toBe(36)
    expect(lines.join('\n')).toMatch(/No image storage is configured/)
  })

  it('names a seed chat it skipped because a real chat holds the pair (RC.21)', async () => {
    await runSeed({ db: handle.db, blobs: undefined, label: 'test database', now: NOW, log: () => {} })
    const key = (await handle.db.$client.query(`SELECT direct_key FROM conversations WHERE is_seed AND kind = 'direct' ORDER BY id LIMIT 1`)).rows[0].direct_key as string
    await handle.db.$client.query(`DELETE FROM conversations WHERE direct_key = $1`, [key])
    await handle.db.$client.query(`INSERT INTO conversations (id, kind, direct_key, created_at) VALUES ('real-direct', 'direct', $1, now())`, [key])
    const lines: string[] = []
    await runSeed({ db: handle.db, blobs: undefined, label: 'test database', now: NOW, log: (l: string) => lines.push(l) })
    expect(lines.filter((l) => l.startsWith('Skipped the seed chat of '))).toEqual(['Skipped the seed chat of maya-rosen and dana-levi: a real chat between them already exists.'])
  })
})

describe('runUnseed', () => {
  it('deletes the rows and the objects and logs how many images', async () => {
    const blobs = new MemoryBlobStore()
    await runSeed({ db: handle.db, blobs, label: 'x', now: NOW, log: () => {} })
    const lines: string[] = []
    const result = await runUnseed({ db: handle.db, blobs, label: 'test database', log: (l: string) => lines.push(l) })
    expect(result.media).toBe(SEED_MEDIA_FILES.length)
    expect(blobs.keys()).toEqual([])
    expect(await count('media')).toBe(0)
    expect(lines.join('\n')).toContain(`${SEED_MEDIA_FILES.length} images were deleted`)
  })

  it('without a store leaves the objects and says to run media:orphans', async () => {
    const blobs = new MemoryBlobStore()
    await runSeed({ db: handle.db, blobs, label: 'x', now: NOW, log: () => {} })
    const lines: string[] = []
    const result = await runUnseed({ db: handle.db, blobs: undefined, label: 'test database', log: (l: string) => lines.push(l) })
    expect(result.objectsLeft).toBe(SEED_MEDIA_FILES.length)
    expect(blobs.keys()).toHaveLength(SEED_MEDIA_FILES.length * 2)
    expect(lines.join('\n')).toContain('npm run media:orphans -- --delete.')
    expect(lines.join('\n')).not.toContain('--remote')
  })

  it('after --remote names the --remote form of the orphans command', async () => {
    const blobs = new MemoryBlobStore()
    await runSeed({ db: handle.db, blobs, label: 'x', now: NOW, log: () => {} })
    const lines: string[] = []
    await runUnseed({ db: handle.db, blobs: undefined, remote: true, label: 'x', log: (l: string) => lines.push(l) })
    expect(lines.join('\n')).toContain('npm run media:orphans -- --delete --remote')
  })
})
