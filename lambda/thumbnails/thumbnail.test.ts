// Thumbnail Lambda (IM-spec, Thumbnail Lambda). Runs in the `server` Vitest project against the real sharp in
// lambda/thumbnails/node_modules (`npm run lambda:install`); a missing install FAILS, it never skips (IM ruling 8).
// S3 is faked: the handler takes `{ s3 }`. Fixtures: lambda/thumbnails/fixtures (made by fixtures/make-fixtures.mjs).
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { MEDIA_CACHE_CONTROL } from '../../shared/rules/media.ts'
import { loadSharp, makeThumbnail } from './thumbnail.mjs'

const here = new URL('./', import.meta.url)
const fixture = (name: string): Buffer => readFileSync(new URL(`fixtures/${name}`, here))

const INSTALL_HINT = 'run npm run lambda:install'

async function meta(buf: Uint8Array | Buffer) {
  const sharp = await loadSharp()
  return sharp(Buffer.from(buf), { animated: true }).metadata()
}

describe('the Lambda install', () => {
  it('has sharp and the AWS SDK installed (fails, never skips, when not)', () => {
    for (const dep of ['sharp', '@aws-sdk/client-s3']) {
      if (!existsSync(new URL(`node_modules/${dep}/package.json`, here))) {
        throw new Error(`lambda/thumbnails/node_modules/${dep} is missing: ${INSTALL_HINT}`)
      }
    }
  })

  it('loadSharp says to run npm run lambda:install when sharp is not installed', async () => {
    const notFound = Object.assign(new Error("Cannot find package 'sharp'"), { code: 'ERR_MODULE_NOT_FOUND' })
    await expect(loadSharp(() => Promise.reject(notFound))).rejects.toThrow(INSTALL_HINT)
  })

  it('loadSharp does not hide another load error behind the install hint', async () => {
    await expect(loadSharp(() => Promise.reject(new Error('boom')))).rejects.toThrow('boom')
  })
})

describe('makeThumbnail', () => {
  it('shrinks 1600x900 to 480x270 WebP', async () => {
    const out = await makeThumbnail(fixture('large-1600x900.webp'), 'image/webp')
    expect([out.width, out.height]).toEqual([480, 270])
    const m = await meta(out.body)
    expect(m.format).toBe('webp')
    expect([m.width, m.height]).toEqual([480, 270])
  })

  it('never upscales: 300x200 stays 300x200', async () => {
    const out = await makeThumbnail(fixture('small-300x200.webp'), 'image/webp')
    expect([out.width, out.height]).toEqual([300, 200])
    expect(await meta(out.body)).toMatchObject({ format: 'webp', width: 300, height: 200 })
  })

  it('turns an animated GIF into a still WebP of its first frame', async () => {
    const gif = fixture('animated-600x400.gif')
    expect((await meta(gif)).pages).toBeGreaterThan(1) // the fixture really is animated
    const out = await makeThumbnail(gif, 'image/gif')
    expect([out.width, out.height]).toEqual([480, 320])
    const m = await meta(out.body)
    expect(m.format).toBe('webp')
    expect(m.pages ?? 1).toBe(1)
    expect([m.width, m.height]).toEqual([480, 320])
  })

  it('writes no EXIF or other metadata', async () => {
    const out = await makeThumbnail(fixture('large-1600x900.webp'), 'image/webp')
    const m = await meta(out.body)
    expect(m.exif).toBeUndefined()
    expect(m.icc).toBeUndefined()
  })

  it('refuses bytes that are not an image, and an unsupported type', async () => {
    await expect(makeThumbnail(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'image/webp')).rejects.toThrow()
    await expect(makeThumbnail(fixture('small-300x200.webp'), 'image/svg+xml')).rejects.toThrow(/unsupported/i)
  })
})

// ---- handler ----------------------------------------------------------------------------------------------------

type Call = { name: string; input: Record<string, unknown> }

/** A fake S3 client: `objects` is the bucket, `tags` the state tag of each key. Records every command. */
function fakeS3(objects: Record<string, { body: Buffer; type: string; tags?: Record<string, string> }>) {
  const calls: Call[] = []
  const puts: Record<string, { body: Buffer; type?: string; cache?: string; tagging?: string }> = {}
  return {
    calls,
    puts,
    async send(command: { constructor: { name: string }; input: Record<string, unknown> }) {
      const name = command.constructor.name
      const input = command.input
      calls.push({ name, input })
      const key = input.Key as string
      if (name === 'GetObjectCommand') {
        const o = objects[key]
        if (!o) throw Object.assign(new Error('NoSuchKey'), { name: 'NoSuchKey' })
        return {
          ContentType: o.type,
          Body: { transformToByteArray: async () => new Uint8Array(o.body) },
        }
      }
      if (name === 'GetObjectTaggingCommand') {
        const o = objects[key]
        if (!o) throw Object.assign(new Error('NoSuchKey'), { name: 'NoSuchKey' })
        return { TagSet: Object.entries(o.tags ?? {}).map(([Key, Value]) => ({ Key, Value })) }
      }
      if (name === 'PutObjectCommand') {
        puts[key] = {
          body: Buffer.from(input.Body as Uint8Array),
          type: input.ContentType as string | undefined,
          cache: input.CacheControl as string | undefined,
          tagging: input.Tagging as string | undefined,
        }
        return {}
      }
      throw new Error(`the Lambda role does not allow ${name}`)
    },
  }
}

const event = (...keys: string[]) => ({
  Records: keys.map((key) => ({ s3: { bucket: { name: 'promptpit-test' }, object: { key } } })),
})

async function loadHandler() {
  try {
    return (await import('./index.mjs')).handler
  } catch (e) {
    throw new Error(`could not load the Lambda (${INSTALL_HINT}): ${String((e as Error).message)}`)
  }
}

describe('handler', () => {
  it('does nothing for a key under thumbs/ (it can never loop)', async () => {
    const handler = await loadHandler()
    const s3 = fakeS3({})
    await handler(event('thumbs/x.webp'), { s3 })
    expect(s3.calls).toEqual([])
  })

  it('does nothing for a key outside media/', async () => {
    const handler = await loadHandler()
    const s3 = fakeS3({})
    await handler(event('other/x', 'avatars/x', 'media'), { s3 })
    expect(s3.calls).toEqual([])
  })

  it('writes thumbs/<id>.webp with the same state tag and the shared Cache-Control', async () => {
    const handler = await loadHandler()
    const s3 = fakeS3({ 'media/x': { body: fixture('large-1600x900.webp'), type: 'image/webp', tags: { state: 'attached' } } })
    await handler(event('media/x'), { s3 })
    expect(Object.keys(s3.puts)).toEqual(['thumbs/x.webp'])
    const put = s3.puts['thumbs/x.webp']
    expect(put?.tagging).toBe('state=attached')
    expect(put?.cache).toBe(MEDIA_CACHE_CONTROL)
    expect(put?.type).toBe('image/webp')
    expect(await meta(put?.body ?? Buffer.alloc(0))).toMatchObject({ format: 'webp', width: 480, height: 270 })
  })

  it('copies an unattached state tag too', async () => {
    const handler = await loadHandler()
    const s3 = fakeS3({ 'media/y': { body: fixture('small-300x200.webp'), type: 'image/webp', tags: { state: 'unattached' } } })
    await handler(event('media/y'), { s3 })
    expect(s3.puts['thumbs/y.webp']?.tagging).toBe('state=unattached')
  })

  it('makes a still WebP of a GIF', async () => {
    const handler = await loadHandler()
    const s3 = fakeS3({ 'media/g': { body: fixture('animated-600x400.gif'), type: 'image/gif', tags: { state: 'attached' } } })
    await handler(event('media/g'), { s3 })
    const m = await meta(s3.puts['thumbs/g.webp']?.body ?? Buffer.alloc(0))
    expect(m.format).toBe('webp')
    expect(m.pages ?? 1).toBe(1)
  })

  it('is idempotent: a retry writes the same key with the same bytes and tag', async () => {
    const handler = await loadHandler()
    const s3 = fakeS3({ 'media/x': { body: fixture('large-1600x900.webp'), type: 'image/webp', tags: { state: 'attached' } } })
    await handler(event('media/x'), { s3 })
    const first = s3.puts['thumbs/x.webp']
    await handler(event('media/x'), { s3 })
    expect(Object.keys(s3.puts)).toEqual(['thumbs/x.webp'])
    expect(s3.puts['thumbs/x.webp']).toEqual(first)
    expect(s3.calls.filter((c) => c.name === 'PutObjectCommand')).toHaveLength(2)
  })

  it('needs nothing beyond the IAM policy: GetObject, GetObjectTagging on media/*, PutObject on thumbs/*', async () => {
    const handler = await loadHandler()
    const s3 = fakeS3({ 'media/x': { body: fixture('small-300x200.webp'), type: 'image/webp', tags: { state: 'attached' } } })
    await handler(event('media/x'), { s3 })
    const policy = JSON.parse(readFileSync(new URL('../../infra/s3/iam-lambda-policy.json', import.meta.url), 'utf8')) as {
      Statement: { Action: string[]; Resource: string }[]
    }
    const allowed = (action: string, key: string) =>
      policy.Statement.some(
        (s) =>
          s.Action.includes(`s3:${action}`) && key.startsWith(s.Resource.replace('arn:aws:s3:::<bucket>/', '').replace('*', '')),
      )
    for (const c of s3.calls) {
      const action = c.name.replace(/Command$/, '')
      const key = c.input.Key as string
      // PutObject with a Tagging header also needs s3:PutObjectTagging, which the policy grants on thumbs/* only.
      expect(allowed(action, key), `${action} on ${key}`).toBe(true)
      if (action === 'PutObject' && c.input.Tagging) expect(allowed('PutObjectTagging', key)).toBe(true)
    }
  })

  it('decodes the URL-encoded key of an S3 event', async () => {
    const handler = await loadHandler()
    const s3 = fakeS3({ 'media/a b': { body: fixture('small-300x200.webp'), type: 'image/webp', tags: { state: 'attached' } } })
    await handler(event('media/a+b'), { s3 })
    expect(Object.keys(s3.puts)).toEqual(['thumbs/a b.webp'])
  })

  it('skips an object that is not an image instead of failing the invocation, and goes on with the next record', async () => {
    const handler = await loadHandler()
    const s3 = fakeS3({
      'media/bad': { body: Buffer.from('not an image'), type: 'image/webp', tags: { state: 'attached' } },
      'media/ok': { body: fixture('small-300x200.webp'), type: 'image/webp', tags: { state: 'attached' } },
    })
    await handler(event('media/bad', 'media/ok'), { s3 })
    expect(Object.keys(s3.puts)).toEqual(['thumbs/ok.webp'])
  })

  it('lets an S3 error fail the invocation, so S3 retries it', async () => {
    const handler = await loadHandler()
    const s3 = fakeS3({})
    await expect(handler(event('media/missing'), { s3 })).rejects.toThrow('NoSuchKey')
  })
})

describe('the Lambda source', () => {
  it('copies MEDIA_CACHE_CONTROL as a literal and imports nothing from the app', () => {
    const src = readFileSync(new URL('index.mjs', here), 'utf8')
    expect(src).toContain(`'${MEDIA_CACHE_CONTROL}'`)
    expect(src).not.toMatch(/from ['"][^'"]*(shared|\.\.\/\.\.)/)
  })

  it('pins sharp and the SDK exactly', () => {
    const pkg = JSON.parse(readFileSync(new URL('package.json', here), 'utf8')) as { dependencies: Record<string, string> }
    for (const [name, spec] of Object.entries(pkg.dependencies)) expect(spec, name).toMatch(/^\d+\.\d+\.\d+$/)
    expect(Object.keys(pkg.dependencies).sort()).toEqual(['@aws-sdk/client-s3', 'sharp'])
  })
})
