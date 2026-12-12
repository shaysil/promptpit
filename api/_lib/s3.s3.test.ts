// Live S3BlobStore tests on the `-test` bucket (IM.7; PLAN IM Review focus 1 and 3). They are the only tests that call AWS.
//
// Run with `npm run test:s3` (scripts/test-s3.mjs): it loads AWS_REGION, S3_TEST_BUCKET and the `promptpit-dev` keys
// from .env.local and runs the `s3` Vitest project, which has no MSW (a signed URL or POST body must never reach a
// test log). Without them this file fails: run `npm run aws:setup -- --dev`. Every key lives under `test/<runId>/`
// and the run deletes it afterwards.
//
// Never put a signed URL, a POST field or a credential in an assertion message: compare with `===` and `toBe(true)`.
import { randomUUID } from 'node:crypto'
import { GetObjectTaggingCommand, HeadObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { afterAll, describe, expect, it } from 'vitest'
import { MEDIA_CACHE_CONTROL, mediaKey, thumbKey } from '../../shared/rules/media.ts'
import { S3BlobStore } from './s3.ts'

const { AWS_REGION: region, S3_TEST_BUCKET: bucket, AWS_ACCESS_KEY_ID: accessKeyId, AWS_SECRET_ACCESS_KEY: secretAccessKey } = process.env
const live = Boolean(region && bucket && accessKeyId && secretAccessKey)

if (!live) {
  describe('S3BlobStore on the -test bucket (no AWS test environment)', () => {
    it('needs AWS_REGION, S3_TEST_BUCKET and the dev keys', () => {
      throw new Error('The S3 test environment is not set. Run `npm run aws:setup -- --dev`, then `npm run test:s3`.')
    })
  })
} else {
describe('S3BlobStore on the -test bucket', () => {
  const runId = randomUUID().slice(0, 8)
  const keyPrefix = `test/${runId}/`
  const credentials = { accessKeyId: accessKeyId as string, secretAccessKey: secretAccessKey as string }
  const store = new S3BlobStore({ region: region as string, bucket: bucket as string, credentials, keyPrefix, pageSize: 2 })
  // For checks the store has no method for: the tag set and the stored Cache-Control.
  const client = new S3Client({ region: region as string, credentials })
  const tagsOf = async (key: string) =>
    Object.fromEntries(
      ((await client.send(new GetObjectTaggingCommand({ Bucket: bucket as string, Key: keyPrefix + key }))).TagSet ?? []).map((t) => [t.Key, t.Value]),
    )
  const bytes = (n: number) => new Uint8Array(n).fill(7)

  /** POST like the browser does: the policy fields, then the file last. */
  const post = (target: { url: string; fields: Record<string, string> }, body: Uint8Array, overrides: Record<string, string | null> = {}) => {
    const form = new FormData()
    for (const [name, value] of Object.entries({ ...target.fields, ...overrides })) if (value !== null) form.append(name, value)
    form.append('file', new Blob([new Uint8Array(body)]))
    return fetch(target.url, { method: 'POST', body: form })
  }

  afterAll(async () => {
    const keys: string[] = []
    for (const prefix of ['media/', 'thumbs/'] as const) {
      for (let cursor: string | undefined; ; ) {
        const page = await store.list(prefix, cursor)
        keys.push(...page.items.map((i) => i.key))
        cursor = page.next
        if (!cursor) break
      }
    }
    await store.delete(keys)
    expect([(await store.list('media/')).items.length, (await store.list('thumbs/')).items.length]).toEqual([0, 0])
  })

  it('presigns an upload and accepts a 10-byte POST that head() then reports, tagged unattached with the cache header', async () => {
    const key = mediaKey('up-ok')
    const target = await store.presignUpload({ key, mime: 'image/webp', maxBytes: 10 })
    const res = await post(target, bytes(10))
    expect(res.status).toBe(204)
    expect(await store.head(key)).toEqual({ bytes: 10, contentType: 'image/webp' })
    expect(await tagsOf(key)).toEqual({ state: 'unattached' })
    expect((await client.send(new HeadObjectCommand({ Bucket: bucket as string, Key: keyPrefix + key }))).CacheControl).toBe(MEDIA_CACHE_CONTROL)
  })

  it('refuses maxBytes + 1, another Content-Type, a missing tagging field and a changed tag, and leaves no object', async () => {
    const key = mediaKey('up-bad')
    const target = await store.presignUpload({ key, mime: 'image/webp', maxBytes: 10 })
    for (const [label, res] of [
      ['too big', await post(target, bytes(11))],
      ['empty', await post(target, bytes(0))],
      ['other type', await post(target, bytes(10), { 'Content-Type': 'image/png' })],
      ['no type', await post(target, bytes(10), { 'Content-Type': null })],
      ['no tagging', await post(target, bytes(10), { tagging: null })],
      ['attached tag', await post(target, bytes(10), { tagging: '<Tagging><TagSet><Tag><Key>state</Key><Value>attached</Value></Tag></TagSet></Tagging>' })],
      ['other key', await post(target, bytes(10), { key: `${keyPrefix}${mediaKey('elsewhere')}` })],
    ] as const) {
      expect(res.status, label).toBeGreaterThanOrEqual(400)
      expect(res.status, label).toBeLessThan(500)
    }
    expect(await store.head(key)).toBeNull()
    expect(await store.head(mediaKey('elsewhere'))).toBeNull()
  })

  it('setStateTag changes the tag of each key and ignores a missing key', async () => {
    const a = mediaKey('tag-a')
    const b = thumbKey('tag-a')
    await store.put(a, bytes(10), 'image/webp', 'unattached')
    await store.put(b, bytes(10), 'image/webp', 'unattached')
    expect(await tagsOf(a)).toEqual({ state: 'unattached' })
    await store.setStateTag([a, b, mediaKey('tag-missing')], 'attached')
    expect(await tagsOf(a)).toEqual({ state: 'attached' })
    expect(await tagsOf(b)).toEqual({ state: 'attached' })
    await store.setStateTag([a], 'unattached')
    expect(await tagsOf(a)).toEqual({ state: 'unattached' })
  })

  it('put, read, readHead and head round-trip an object, and a missing one is null or empty', async () => {
    const key = mediaKey('rw')
    const body = Uint8Array.from({ length: 100 }, (_, i) => i)
    await store.put(key, body, 'image/gif', 'attached')
    expect(await store.head(key)).toEqual({ bytes: 100, contentType: 'image/gif' })
    expect(await tagsOf(key)).toEqual({ state: 'attached' })
    expect(await store.read(key)).toEqual({ body, contentType: 'image/gif' })
    expect(await store.readHead(key, 64)).toEqual(body.slice(0, 64))
    expect(await store.readHead(key, 1000)).toEqual(body)
    expect(await store.head(mediaKey('nope'))).toBeNull()
    expect(await store.read(mediaKey('nope'))).toBeNull()
    expect(await store.readHead(mediaKey('nope'), 64)).toEqual(new Uint8Array(0))
  })

  it('delete removes the objects and ignores a missing key', async () => {
    const keys = [mediaKey('del-a'), mediaKey('del-b')]
    for (const key of keys) await store.put(key, bytes(10), 'image/webp', 'attached')
    await store.delete([...keys, mediaKey('del-missing')])
    for (const key of keys) expect(await store.head(key)).toBeNull()
    await store.delete([])
  })

  it('list pages with the cursor, one prefix at a time', async () => {
    const ids = ['l1', 'l2', 'l3', 'l4', 'l5']
    for (const id of ids) await store.put(mediaKey(id), bytes(3), 'image/webp', 'attached')
    await store.put(thumbKey('l1'), bytes(4), 'image/webp', 'attached')
    const seen: { key: string; bytes: number }[] = []
    let pages = 0
    for (let cursor: string | undefined; ; ) {
      const page = await store.list('media/', cursor)
      expect(page.items.length).toBeLessThanOrEqual(2)
      seen.push(...page.items)
      pages += 1
      cursor = page.next
      if (!cursor) break
    }
    const mine = seen.filter((i) => ids.some((id) => i.key === mediaKey(id)))
    expect(mine.map((i) => i.key).sort()).toEqual(ids.map(mediaKey).sort())
    expect(mine.every((i) => i.bytes === 3)).toBe(true)
    expect(pages).toBeGreaterThanOrEqual(3)
    // One prefix at a time: thumbs/ lists only thumbnails (earlier tests in this file left their own there too).
    const thumbs = (await store.list('thumbs/')).items
    expect(thumbs.every((i) => i.key.startsWith('thumbs/'))).toBe(true)
    expect(thumbs.filter((i) => i.key === thumbKey('l1'))).toEqual([{ key: thumbKey('l1'), bytes: 4 }])
  })

  it('a signed GET URL works now, from the Monday signing date, and is the same on a second call', async () => {
    const key = mediaKey('get')
    const body = Uint8Array.from({ length: 20 }, (_, i) => 255 - i)
    await store.put(key, body, 'image/webp', 'attached')
    const now = new Date()
    const url = await store.signedGetUrl(key, now)
    const url2 = await store.signedGetUrl(key, new Date(now.getTime() + 1000))
    expect(url2 === url).toBe(true)
    const res = await fetch(url)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/webp')
    expect(res.headers.get('cache-control')).toBe(MEDIA_CACHE_CONTROL)
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(body)
    const tampered = await fetch(url.replace(/X-Amz-Signature=[0-9a-f]+/, `X-Amz-Signature=${'0'.repeat(64)}`))
    expect(tampered.status).toBe(403)
  })
})
}
