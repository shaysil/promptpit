// Offline checks of S3BlobStore: presigning is pure computation, so fake credentials are enough. The live tests
// (which call AWS) are in s3.s3.test.ts.
import { CopyObjectCommand, PutObjectTaggingCommand } from '@aws-sdk/client-s3'
import { describe, expect, it } from 'vitest'
import { MEDIA_CACHE_CONTROL } from '../../shared/rules/media.ts'
import { ConfigError } from './env.ts'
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
    const { url, fields } = await store.presignUpload({ key: 'uploads/abc', mime: 'image/webp', maxBytes: 1000 })
    expect(url).toBe('https://promptpit-x-test.s3.eu-north-1.amazonaws.com/')
    expect(fields['Content-Type']).toBe('image/webp')
    expect(fields['Cache-Control']).toBe(MEDIA_CACHE_CONTROL)
    expect(fields.tagging).toBe(TAGGING)
    expect(fields.key).toBe('test/run1/uploads/abc')
    expect(fields.bucket).toBe('promptpit-x-test')
    expect(fields.Policy).toBeTruthy()
    expect(fields['X-Amz-Signature']).toBeTruthy()
  })

  it('writes a policy that repeats those fields and limits the size to 1..maxBytes', async () => {
    const { fields } = await store.presignUpload({ key: 'uploads/abc', mime: 'image/gif', maxBytes: 2_097_152 })
    const policy = JSON.parse(Buffer.from(fields.Policy as string, 'base64').toString('utf8')) as { expiration: string; conditions: unknown[] }
    expect(policy.conditions).toContainEqual(['content-length-range', 1, 2_097_152])
    expect(policy.conditions).toContainEqual({ 'Content-Type': 'image/gif' })
    expect(policy.conditions).toContainEqual({ 'Cache-Control': MEDIA_CACHE_CONTROL })
    expect(policy.conditions).toContainEqual({ tagging: TAGGING })
    expect(policy.conditions).toContainEqual({ key: 'test/run1/uploads/abc' })
    expect(policy.conditions).toContainEqual({ bucket: 'promptpit-x-test' })
    // The only free-form condition would be a `starts-with` one: there is none.
    expect(policy.conditions.some((c) => Array.isArray(c) && c[0] === 'starts-with')).toBe(false)
  })

  it('expires in 10 minutes', async () => {
    const before = Date.now()
    const { fields } = await store.presignUpload({ key: 'uploads/abc', mime: 'image/webp', maxBytes: 10 })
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

describe('S3BlobStore guards', () => {
  const credentials = { accessKeyId: 'AKIAFAKE', secretAccessKey: 'fake' }

  it.each(['promptpit-x', 'promptpit-x-dev'])('refuses bucket %s under tests, without naming it', (bucket) => {
    const make = () => new S3BlobStore({ region: 'eu-north-1', bucket, credentials })
    expect(make).toThrow(ConfigError)
    expect(make).toThrow('S3_BUCKET must be a -test bucket under tests')
    expect(make).not.toThrow(bucket)
  })

  it.each(['uploads/abc-123', 'uploads/ABC', 'uploads/01H0000000000000000000000'])('presigns the key %s', async (key) => {
    await expect(store.presignUpload({ key, mime: 'image/webp', maxBytes: 10 })).resolves.toBeDefined()
  })

  it.each([
    'uploads/${filename}',
    'uploads/',
    'uploads/a/b',
    'uploads/a.webp',
    '../uploads/a',
    'test/run1/uploads/a',
    'media/abc', // the browser never writes the served key
    'thumbs/abc',
    'other/a',
    'media/a b',
    '',
  ])('refuses the key %j', async (key) => {
    await expect(store.presignUpload({ key, mime: 'image/webp', maxBytes: 10 })).rejects.toThrow('presignUpload')
  })
})

/** A store whose client answers from `answer` and records every command it was sent. */
function stubbed(answer: (command: unknown) => Promise<unknown> | unknown) {
  const sent: unknown[] = []
  const fake = new S3BlobStore({
    region: 'eu-north-1',
    bucket: 'promptpit-x-test',
    credentials: { accessKeyId: 'AKIAFAKE', secretAccessKey: 'fake' },
    keyPrefix: 'test/run1/',
  })
  ;(fake as unknown as { client: { send: (c: unknown) => Promise<unknown> } }).client = {
    send: async (command) => {
      sent.push(command)
      return answer(command)
    },
  }
  return { store: fake, sent }
}

describe('S3BlobStore.copyIfMatch (offline, with a stubbed client)', () => {
  it('sends CopyObject with the source ETag as a precondition and keeps the tags and the headers', async () => {
    const { store: fake, sent } = stubbed(() => ({}))
    expect(await fake.copyIfMatch('uploads/abc', 'media/abc', '"0123456789abcdef0123456789abcdef"')).toBe(true)
    expect(sent).toHaveLength(1)
    expect(sent[0]).toBeInstanceOf(CopyObjectCommand)
    expect((sent[0] as CopyObjectCommand).input).toEqual({
      Bucket: 'promptpit-x-test',
      Key: 'test/run1/media/abc',
      CopySource: 'promptpit-x-test/test/run1/uploads/abc',
      CopySourceIfMatch: '"0123456789abcdef0123456789abcdef"',
      TaggingDirective: 'COPY',
      MetadataDirective: 'COPY',
    })
  })

  it('answers false for a failed precondition (412) and a missing source, and throws for anything else', async () => {
    const failing = (name: string, status: number) => stubbed(() => Promise.reject(Object.assign(new Error('x'), { name, $metadata: { httpStatusCode: status } })))
    expect(await failing('PreconditionFailed', 412).store.copyIfMatch('uploads/a', 'media/a', '"e"')).toBe(false)
    expect(await failing('NoSuchKey', 404).store.copyIfMatch('uploads/a', 'media/a', '"e"')).toBe(false)
    await expect(failing('AccessDenied', 403).store.copyIfMatch('uploads/a', 'media/a', '"e"')).rejects.toThrow()
    const { store: none, sent } = stubbed(() => ({}))
    expect(await none.copyIfMatch('uploads/a', 'media/a', '')).toBe(false)
    expect(sent).toHaveLength(0)
  })
})

describe('S3BlobStore.setStateTag order (offline, with a stubbed client)', () => {
  it('finishes tagging every original before it starts on a thumbnail', async () => {
    const events: string[] = []
    const { store: fake } = stubbed(async (command) => {
      const key = (command as PutObjectTaggingCommand).input.Key as string
      events.push(`start ${key}`)
      await new Promise((resolve) => setTimeout(resolve, key.includes('/media/') ? 20 : 0)) // originals are slower
      events.push(`end ${key}`)
      return {}
    })
    await fake.setStateTag(['thumbs/a.webp', 'media/a', 'thumbs/b.webp', 'media/b'], 'attached')
    const firstThumbStart = events.findIndex((e) => e.startsWith('start') && e.includes('/thumbs/'))
    const lastOriginalEnd = events.map((e, i) => (e.startsWith('end') && e.includes('/media/') ? i : -1)).reduce((a, b) => Math.max(a, b))
    expect(firstThumbStart).toBeGreaterThan(lastOriginalEnd)
    expect(events.filter((e) => e.startsWith('start'))).toHaveLength(4)
  })
})

describe('S3BlobStore client limits', () => {
  it('bounds the connection, the request and the retries, so a hung S3 cannot hold a database lock for long', async () => {
    type Handler = { configProvider: Promise<Record<string, unknown>> } // smithy resolves its options lazily, on a first request
    const client = (store as unknown as { client: { config: { requestHandler: Handler; maxAttempts(): Promise<number> } } }).client
    expect(await client.config.requestHandler.configProvider).toMatchObject({
      connectionTimeout: 3000,
      requestTimeout: 5000,
      throwOnRequestTimeout: true,
    })
    expect(await client.config.maxAttempts()).toBe(2)
  })
})
