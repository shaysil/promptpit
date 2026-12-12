// Offline checks of S3BlobStore: presigning is pure computation, so fake credentials are enough. The live tests
// (which call AWS) are in s3.s3.test.ts.
import { describe, expect, it } from 'vitest'
import { MEDIA_CACHE_CONTROL } from '../../shared/rules/media.ts'
import { S3BlobStore, stateTaggingXml } from './s3.ts'

const store = new S3BlobStore({
  region: 'eu-north-1',
  bucket: 'promptpit-x-test',
  credentials: { accessKeyId: 'AKIAFAKE', secretAccessKey: 'fake' },
  keyPrefix: 'test/run1/',
})

const TAGGING = '<Tagging><TagSet><Tag><Key>state</Key><Value>unattached</Value></Tag></TagSet></Tagging>'

describe('S3BlobStore.presignUpload', () => {
  it('posts to the bucket origin with the type, cache control and unattached tag as fields', async () => {
    const { url, fields } = await store.presignUpload({ key: 'media/abc', mime: 'image/webp', maxBytes: 1000 })
    expect(url).toBe('https://promptpit-x-test.s3.eu-north-1.amazonaws.com/')
    expect(fields['Content-Type']).toBe('image/webp')
    expect(fields['Cache-Control']).toBe(MEDIA_CACHE_CONTROL)
    expect(fields.tagging).toBe(TAGGING)
    expect(fields.key).toBe('test/run1/media/abc')
    expect(fields.bucket).toBe('promptpit-x-test')
    expect(fields.Policy).toBeTruthy()
    expect(fields['X-Amz-Signature']).toBeTruthy()
  })

  it('writes a policy that repeats those fields and limits the size to 1..maxBytes', async () => {
    const { fields } = await store.presignUpload({ key: 'media/abc', mime: 'image/gif', maxBytes: 2_097_152 })
    const policy = JSON.parse(Buffer.from(fields.Policy as string, 'base64').toString('utf8')) as { expiration: string; conditions: unknown[] }
    expect(policy.conditions).toContainEqual(['content-length-range', 1, 2_097_152])
    expect(policy.conditions).toContainEqual({ 'Content-Type': 'image/gif' })
    expect(policy.conditions).toContainEqual({ 'Cache-Control': MEDIA_CACHE_CONTROL })
    expect(policy.conditions).toContainEqual({ tagging: TAGGING })
    expect(policy.conditions).toContainEqual({ key: 'test/run1/media/abc' })
    expect(policy.conditions).toContainEqual({ bucket: 'promptpit-x-test' })
    // The only free-form condition would be a `starts-with` one: there is none.
    expect(policy.conditions.some((c) => Array.isArray(c) && c[0] === 'starts-with')).toBe(false)
  })

  it('expires in 10 minutes', async () => {
    const before = Date.now()
    const { fields } = await store.presignUpload({ key: 'media/abc', mime: 'image/webp', maxBytes: 10 })
    const policy = JSON.parse(Buffer.from(fields.Policy as string, 'base64').toString('utf8')) as { expiration: string }
    const left = new Date(policy.expiration).getTime() - before
    expect(left).toBeGreaterThan(590_000)
    expect(left).toBeLessThanOrEqual(601_000)
  })
})

describe('stateTaggingXml', () => {
  it('is the tagging XML S3 reads', () => {
    expect(stateTaggingXml('unattached')).toBe(TAGGING)
    expect(stateTaggingXml('attached')).toContain('<Value>attached</Value>')
  })
})
