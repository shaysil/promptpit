// Live S3BlobStore tests on the `-test` bucket (IM.7; PLAN IM Review focus 1 and 3). They are the only tests that call AWS.
//
// Run with `npm run test:s3` (scripts/test-s3.mjs): it loads AWS_REGION, S3_TEST_BUCKET and the `promptpit-dev` keys
// from .env.local and runs the `s3` Vitest project, which has no MSW (a signed URL or POST body must never reach a
// test log). Without them this file fails: run `npm run aws:setup -- --dev`. Every key lives under `test/<runId>/`
// and the run deletes it afterwards.
//
// The shared contract (blob-store.contract.ts) runs here against S3; the cases below it need AWS itself.
//
// Never put a signed URL, a POST field or a credential in an assertion message: compare with `===` and `toBe(true)`.
import { randomUUID } from 'node:crypto'
import { GetObjectTaggingCommand, HeadObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { afterAll, describe, expect, it } from 'vitest'
import { MEDIA_CACHE_CONTROL, mediaKey } from '../../shared/rules/media.ts'
import { buildUploadForm, describeBlobStoreContract } from './blob-store.contract.ts'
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

  afterAll(async () => {
    const keys: string[] = []
    for (const prefix of ['media/', 'thumbs/', 'uploads/'] as const) {
      for (let cursor: string | undefined; ; ) {
        const page = await store.list(prefix, cursor)
        keys.push(...page.items.map((i) => i.key))
        cursor = page.next
        if (!cursor) break
      }
    }
    await store.delete(keys)
    expect([(await store.list('media/')).items.length, (await store.list('thumbs/')).items.length, (await store.list('uploads/')).items.length]).toEqual([0, 0, 0])
  })

  describeBlobStoreContract('S3BlobStore on the -test bucket', () => ({
    store,
    // POST like the browser does: the policy fields, then the file last.
    post: (target, body, overrides) => fetch(target.url, { method: 'POST', body: buildUploadForm(target, body, overrides) }),
    stateOf: async (key) => (await tagsOf(key))['state'] as 'attached' | 'unattached' | undefined,
    cacheControlOf: async (key) =>
      (await client.send(new HeadObjectCommand({ Bucket: bucket as string, Key: keyPrefix + key }))).CacheControl,
    fullKey: (key) => keyPrefix + key,
  }))

  describe('S3BlobStore on the -test bucket (AWS only)', () => {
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
