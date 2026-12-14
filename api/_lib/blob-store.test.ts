import { describe, expect, it } from 'vitest'
import { blobBrowserOrigin, createBlobStore, signingWindow } from './blob-store.ts'
import { ConfigError, serverEnv } from './env.ts'
import { DbBlobStore } from './db-blob-store.ts'
import { S3BlobStore } from './s3.ts'

const at = (iso: string) => new Date(iso)
const HOUR = 3600
const WEEK = 604_800
// 2026-12-14 is a Monday.
const MONDAY = '2026-12-14T00:00:00Z'

describe('signingWindow', () => {
  it.each([
    // [now, signingDate]
    ['Wed 12:00', '2026-12-16T12:00:00Z', MONDAY],
    ['Mon 00:00:00 (the new week)', '2026-12-14T00:00:00Z', MONDAY],
    ['Sun 22:59:59', '2026-12-20T22:59:59Z', MONDAY],
    ['Sun 23:00:00 (exactly one hour left)', '2026-12-20T23:00:00Z', MONDAY],
  ])('%s: signs at Monday 00:00 UTC for 7 days', (_label, now, signingDate) => {
    const w = signingWindow(at(now))
    expect(w.signingDate.toISOString()).toBe(at(signingDate).toISOString())
    expect(w.expiresIn).toBe(WEEK)
  })

  it('Sun 23:00:01 and 23:59:59: signs at the start of the current hour', () => {
    expect(signingWindow(at('2026-12-20T23:00:01Z')).signingDate.toISOString()).toBe('2026-12-20T23:00:00.000Z')
    expect(signingWindow(at('2026-12-20T23:59:59Z')).signingDate.toISOString()).toBe('2026-12-20T23:00:00.000Z')
  })

  it('Mon 00:00:00 of the next week starts a new window', () => {
    expect(signingWindow(at('2026-12-21T00:00:00Z')).signingDate.toISOString()).toBe('2026-12-21T00:00:00.000Z')
  })

  it.each([
    '2026-12-14T00:00:00Z',
    '2026-12-16T12:00:00Z',
    '2026-12-20T22:59:59Z',
    '2026-12-20T23:00:00Z',
    '2026-12-20T23:00:01Z',
    '2026-12-20T23:59:59Z',
    '2026-12-21T00:00:00Z',
    '2026-12-27T23:59:59.999Z',
  ])('%s: never signs in the future, never expires within an hour, never lives over 7 days', (iso) => {
    const now = at(iso)
    const { signingDate, expiresIn } = signingWindow(now)
    expect(signingDate.getTime()).toBeLessThanOrEqual(now.getTime())
    expect(signingDate.getTime() + expiresIn * 1000).toBeGreaterThanOrEqual(now.getTime() + HOUR * 1000)
    expect(expiresIn).toBeLessThanOrEqual(WEEK)
  })
})

describe('signedGetUrl', () => {
  // Presigning is offline, so fake credentials are enough.
  const store = new S3BlobStore({ region: 'eu-north-1', bucket: 'promptpit-x-test', credentials: { accessKeyId: 'AKIAFAKE', secretAccessKey: 'fake' } })

  it('is identical on Wednesday and Friday of one week, and differs the next week', async () => {
    const wed = await store.signedGetUrl('media/a', at('2026-12-16T12:00:00Z'))
    const fri = await store.signedGetUrl('media/a', at('2026-12-18T09:30:00Z'))
    const nextWed = await store.signedGetUrl('media/a', at('2026-12-23T12:00:00Z'))
    expect(fri).toBe(wed)
    expect(nextWed).not.toBe(wed)
  })

  it('is identical at Sun 22:59:59 and Sun 23:00:00, and differs from Sun 23:59:59 and from Mon 00:00:00', async () => {
    const a = await store.signedGetUrl('media/a', at('2026-12-20T22:59:59Z'))
    const b = await store.signedGetUrl('media/a', at('2026-12-20T23:00:00Z'))
    const c = await store.signedGetUrl('media/a', at('2026-12-20T23:59:59Z'))
    const d = await store.signedGetUrl('media/a', at('2026-12-21T00:00:00Z'))
    expect(b).toBe(a)
    expect(c).not.toBe(a)
    expect(d).not.toBe(c)
  })

  it('names the bucket host, the key, the signing date and the lifetime', async () => {
    const url = new URL(await store.signedGetUrl('media/a', at('2026-12-16T12:00:00Z')))
    expect(url.origin).toBe('https://promptpit-x-test.s3.eu-north-1.amazonaws.com')
    expect(url.pathname).toBe('/media/a')
    expect(url.searchParams.get('X-Amz-Date')).toBe('20261214T000000Z')
    expect(url.searchParams.get('X-Amz-Expires')).toBe(String(WEEK))
  })

  it('is different for another key', async () => {
    const now = at('2026-12-16T12:00:00Z')
    expect(await store.signedGetUrl('media/b', now)).not.toBe(await store.signedGetUrl('media/a', now))
  })
})

describe('createBlobStore and blobBrowserOrigin', () => {
  const s3Vars = { AWS_REGION: 'eu-north-1', S3_BUCKET: 'promptpit-x-test', AWS_ACCESS_KEY_ID: 'AKIAFAKE', AWS_SECRET_ACCESS_KEY: 'fake' }

  it('builds an S3BlobStore from the S3 settings', () => {
    expect(createBlobStore(serverEnv(s3Vars))).toBeInstanceOf(S3BlobStore)
  })

  it('refuses without S3 settings, naming the setting', () => {
    expect(() => createBlobStore(serverEnv({}))).toThrow(ConfigError)
    expect(() => createBlobStore(serverEnv({}))).toThrow('S3_BUCKET')
  })

  it('builds a DbBlobStore for BLOB_STORE=db, with or without S3 settings and without a database call (IM.24)', () => {
    expect(createBlobStore(serverEnv({ BLOB_STORE: 'db' }))).toBeInstanceOf(DbBlobStore)
    expect(createBlobStore(serverEnv({ ...s3Vars, BLOB_STORE: 'db' }))).toBeInstanceOf(DbBlobStore)
  })

  it('gives the bucket origin for the CSP, or nothing without a bucket', () => {
    expect(blobBrowserOrigin(serverEnv(s3Vars))).toBe('https://promptpit-x-test.s3.eu-north-1.amazonaws.com')
    expect(blobBrowserOrigin(serverEnv({}))).toBeUndefined()
  })
})
