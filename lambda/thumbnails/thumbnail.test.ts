// Thumbnail Lambda (IM-spec, Thumbnail Lambda). Runs in the `server` Vitest project against the real sharp in
// lambda/thumbnails/node_modules (`npm run lambda:install`); a missing install FAILS, it never skips (IM ruling 8).
// S3 is faked: the handler takes `{ s3 }`. Fixtures: lambda/thumbnails/fixtures (made by fixtures/make-fixtures.mjs).
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MEDIA_CACHE_CONTROL } from '../../shared/rules/media.ts'
import { loadSharp, makeThumbnail, THUMB_QUALITY, THUMB_WIDTH } from './thumbnail.mjs'
import { FORBIDDEN, REQUIRED } from './zip-rules.mjs'

const here = new URL('./', import.meta.url)
const fixture = (name: string): Buffer => readFileSync(new URL(`fixtures/${name}`, here))

const INSTALL_HINT = 'run npm run lambda:install'

afterEach(() => vi.restoreAllMocks())

/** sharp with the whole API (the `SharpLike` type in thumbnail.d.mts covers only what most tests use). */
// oxlint-disable-next-line typescript/no-explicit-any
type FullSharp = (input: Buffer, options?: Record<string, unknown>) => any
const fullSharp = async () => (await loadSharp()) as unknown as FullSharp

/** The decoded RGB bytes of a WebP or of one GIF page, resized to the thumbnail width. */
async function rgb(buf: Buffer, page?: number): Promise<Buffer> {
  const sharp = await fullSharp()
  const input = sharp(buf, page === undefined ? {} : { page }).resize({ width: THUMB_WIDTH }).removeAlpha().raw()
  return (await input.toBuffer()) as Buffer
}
/** Mean absolute difference per byte of two equally long raw images. */
const meanDiff = (a: Buffer, b: Buffer): number => {
  expect(a.length).toBe(b.length)
  let sum = 0
  for (let i = 0; i < a.length; i++) sum += Math.abs((a[i] ?? 0) - (b[i] ?? 0))
  return sum / a.length
}

async function meta(buf: Uint8Array | Buffer) {
  const sharp = await loadSharp()
  return sharp(Buffer.from(buf), { animated: true }).metadata()
}

/** Every module specifier a source file loads: `from '..'`, `import '..'`, `import('..')` and `require('..')`. */
function importSpecifiers(src: string): string[] {
  const found: { at: number; spec: string }[] = []
  const patterns = [/\bfrom\s*(['"])([^'"]+)\1/g, /\bimport\s*(['"])([^'"]+)\1/g, /\bimport\s*\(\s*(['"])([^'"]+)\1/g, /\brequire\s*\(\s*(['"])([^'"]+)\1/g]
  for (const re of patterns) for (const m of src.matchAll(re)) found.push({ at: m.index ?? 0, spec: m[2] ?? '' })
  return found.sort((x, y) => x.at - y.at).map((f) => f.spec)
}

/**
 * The only modules the Lambda sources may load: sharp, the S3 client, node: built-ins, and `./` files that exist in this
 * folder. Everything else (`../`, `@/`, `@shared/`, `shared/`, `src/`, `api/`, other packages) is refused.
 */
function isAllowedSpecifier(spec: string): boolean {
  if (spec === 'sharp' || spec === '@aws-sdk/client-s3' || spec.startsWith('node:')) return true
  if (!spec.startsWith('./')) return false
  const target = new URL(spec, here)
  const dir = fileURLToPath(here)
  const file = fileURLToPath(target)
  // the file must sit directly in this folder (no `..` or subfolder tricks) and exist
  return path.dirname(file) === path.normalize(dir.replace(/[\\/]$/, '')) && existsSync(target)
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

  it('the GIF thumbnail is frame 0, not another frame (the frames differ in hue)', async () => {
    const gif = fixture('animated-600x400.gif')
    const thumb = await rgb((await makeThumbnail(gif, 'image/gif')).body)
    const frame0 = await rgb(gif, 0)
    const frame1 = await rgb(gif, 1)
    const frame2 = await rgb(gif, 2)
    // the fixture frames really differ from each other, by far more than the WebP coding error
    expect(meanDiff(frame0, frame1)).toBeGreaterThan(20)
    expect(meanDiff(thumb, frame0)).toBeLessThan(8)
    expect(meanDiff(thumb, frame1)).toBeGreaterThan(20)
    expect(meanDiff(thumb, frame2)).toBeGreaterThan(20)
  })

  it('encodes WebP at quality 80', async () => {
    expect(THUMB_QUALITY).toBe(80)
    const sharp = await fullSharp()
    const encode = async (quality: number) =>
      (await sharp(fixture('large-1600x900.webp'), { animated: false })
        .rotate()
        .resize({ width: THUMB_WIDTH, withoutEnlargement: true })
        .webp({ quality })
        .toBuffer()) as Buffer
    const out = await makeThumbnail(fixture('large-1600x900.webp'), 'image/webp')
    expect(out.body.equals(await encode(80))).toBe(true)
    expect(out.body.equals(await encode(70))).toBe(false) // the comparison can tell qualities apart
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
function fakeS3(
  objects: Record<string, { body: Buffer; type: string; tags?: Record<string, string> }>,
  /** Runs after the nth GetObjectTagging has answered (1 = the first): lets a test change the tags mid-run. */
  afterTagRead?: (n: number) => void,
) {
  const calls: Call[] = []
  const retags: Record<string, Record<string, string>> = {}
  let tagReads = 0
  const puts: Record<string, { body: Buffer; type?: string; cache?: string; tagging?: string }> = {}
  return {
    calls,
    puts,
    retags,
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
        const answer = { TagSet: Object.entries(o.tags ?? {}).map(([Key, Value]) => ({ Key, Value })) }
        afterTagRead?.(++tagReads)
        return answer
      }
      if (name === 'PutObjectTaggingCommand') {
        const tagging = input.Tagging as { TagSet: { Key: string; Value: string }[] }
        retags[key] = Object.fromEntries(tagging.TagSet.map((t) => [t.Key, t.Value]))
        return {}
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

/** Whether the IAM policy (infra/s3/iam-lambda-policy.json) lets the Lambda role do `action` on `key`. */
function allowedByPolicy(action: string, key: string): boolean {
  const policy = JSON.parse(readFileSync(new URL('../../infra/s3/iam-lambda-policy.json', import.meta.url), 'utf8')) as {
    Statement: { Action: string[]; Resource: string }[]
  }
  return policy.Statement.some(
    (s) => s.Action.includes(`s3:${action}`) && key.startsWith(s.Resource.replace('arn:aws:s3:::<bucket>/', '').replace('*', '')),
  )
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
    for (const c of s3.calls) {
      const action = c.name.replace(/Command$/, '')
      const key = c.input.Key as string
      // PutObject with a Tagging header also needs s3:PutObjectTagging, which the policy grants on thumbs/* only.
      expect(allowedByPolicy(action, key), `${action} on ${key}`).toBe(true)
      if (action === 'PutObject' && c.input.Tagging) expect(allowedByPolicy('PutObjectTagging', key)).toBe(true)
    }
  })

  it('re-tags the thumbnail when the app tags the original while the Lambda works', async () => {
    const handler = await loadHandler()
    const objects = { 'media/x': { body: fixture('small-300x200.webp'), type: 'image/webp', tags: { state: 'unattached' } as Record<string, string> } }
    // the app attaches the media after the Lambda read the tags (first read) and before the thumbnail exists
    const s3 = fakeS3(objects, (n) => {
      if (n === 1) objects['media/x'].tags = { state: 'attached' }
    })
    await handler(event('media/x'), { s3 })
    expect(s3.puts['thumbs/x.webp']?.tagging).toBe('state=unattached') // written with the old value ...
    expect(s3.retags['thumbs/x.webp']).toEqual({ state: 'attached' }) // ... then corrected
    const order = s3.calls.map((c) => c.name)
    expect(order.indexOf('PutObjectTaggingCommand')).toBeGreaterThan(order.indexOf('PutObjectCommand'))
    for (const c of s3.calls) expect(allowedByPolicy(c.name.replace(/Command$/, ''), c.input.Key as string), c.name).toBe(true)
  })

  it('does not re-tag when the state did not change', async () => {
    const handler = await loadHandler()
    const s3 = fakeS3({ 'media/x': { body: fixture('small-300x200.webp'), type: 'image/webp', tags: { state: 'attached' } } })
    await handler(event('media/x'), { s3 })
    expect(s3.calls.filter((c) => c.name === 'GetObjectTaggingCommand')).toHaveLength(2) // before and after the Put
    expect(s3.retags).toEqual({})
  })

  it('tags the thumbnail when the original had no state tag at first and got one meanwhile', async () => {
    const handler = await loadHandler()
    const objects = { 'media/x': { body: fixture('small-300x200.webp'), type: 'image/webp', tags: {} as Record<string, string> } }
    const s3 = fakeS3(objects, (n) => {
      if (n === 1) objects['media/x'].tags = { state: 'attached' }
    })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    await handler(event('media/x'), { s3 })
    expect(s3.puts['thumbs/x.webp']?.tagging).toBeUndefined()
    expect(s3.retags['thumbs/x.webp']).toEqual({ state: 'attached' })
  })

  it('warns when the original has no state tag (lifecycle will not expire the thumbnail; media:orphans finds it)', async () => {
    const handler = await loadHandler()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const s3 = fakeS3({ 'media/x': { body: fixture('small-300x200.webp'), type: 'image/webp' } })
    await handler(event('media/x'), { s3 })
    expect(s3.puts['thumbs/x.webp']?.tagging).toBeUndefined()
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('media/x'))
  })

  it('keeps the thumbnail and does not fail when the app deleted the original while the Lambda worked', async () => {
    const handler = await loadHandler()
    const objects: Record<string, { body: Buffer; type: string; tags?: Record<string, string> }> = {
      'media/x': { body: fixture('small-300x200.webp'), type: 'image/webp', tags: { state: 'unattached' } },
    }
    const s3 = fakeS3(objects, (n) => {
      if (n === 1) delete objects['media/x'] // the second GetObjectTagging then answers NoSuchKey
    })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await expect(handler(event('media/x'), { s3 })).resolves.toEqual({ made: ['thumbs/x.webp'], skipped: [] })
    expect(s3.puts['thumbs/x.webp']?.tagging).toBe('state=unattached')
    expect(s3.retags).toEqual({})
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('media/x'))
  })

  it('still fails the invocation when the second tag read fails for another reason', async () => {
    const handler = await loadHandler()
    const objects = { 'media/x': { body: fixture('small-300x200.webp'), type: 'image/webp', tags: { state: 'attached' } } }
    const s3 = fakeS3(objects, (n) => {
      if (n === 1) throw Object.assign(new Error('SlowDown'), { name: 'SlowDown' })
    })
    await expect(handler(event('media/x'), { s3 })).rejects.toThrow('SlowDown')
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
  it('copies MEDIA_CACHE_CONTROL as a literal', () => {
    expect(readFileSync(new URL('index.mjs', here), 'utf8')).toContain(`'${MEDIA_CACHE_CONTROL}'`)
  })

  it('finds static, side-effect, re-export and dynamic import specifiers (the scanner below)', () => {
    const src = [
      "import a from '../../shared/x.ts'",
      'import { b } from "./b.mjs"',
      "import 'side-effect'",
      "export * from '../up.mjs'",
      "const c = await import('../../api/y.ts')",
      'const d = require("src/z")',
      "import e from '@/lib/x'",
      "import f from '@shared/domain/y'",
    ].join('\n')
    expect(importSpecifiers(src)).toEqual([
      '../../shared/x.ts',
      './b.mjs',
      'side-effect',
      '../up.mjs',
      '../../api/y.ts',
      'src/z',
      '@/lib/x',
      '@shared/domain/y',
    ])
  })

  it('allows only sharp, the S3 client, node: built-ins and files of this folder (the allowlist)', () => {
    for (const ok of ['sharp', '@aws-sdk/client-s3', 'node:fs', 'node:path', './thumbnail.mjs', './index.mjs']) {
      expect(isAllowedSpecifier(ok), ok).toBe(true)
    }
    for (const bad of [
      '../../shared/x.ts',
      '../up.mjs',
      '@/lib/x',
      '@shared/domain/y',
      'src/z',
      'api/y',
      'zod',
      'fs',
      './missing.mjs',
      './fixtures/../../x.mjs',
      './sub/../../thumbnail.test.ts',
      '/abs/path.mjs',
    ]) {
      expect(isAllowedSpecifier(bad), bad).toBe(false)
    }
  })

  it('imports nothing from the app: only the allowlist, in index.mjs and thumbnail.mjs', () => {
    for (const file of ['index.mjs', 'thumbnail.mjs']) {
      const specs = importSpecifiers(readFileSync(new URL(file, here), 'utf8'))
      expect(specs.length, `${file} imports something`).toBeGreaterThan(0)
      for (const spec of specs) expect(isAllowedSpecifier(spec), `${file}: ${spec}`).toBe(true)
    }
  })

  it('pins sharp and the SDK exactly', () => {
    const pkg = JSON.parse(readFileSync(new URL('package.json', here), 'utf8')) as { dependencies: Record<string, string> }
    for (const [name, spec] of Object.entries(pkg.dependencies)) expect(spec, name).toMatch(/^\d+\.\d+\.\d+$/)
    expect(Object.keys(pkg.dependencies).sort()).toEqual(['@aws-sdk/client-s3', 'sharp'])
  })
})

describe('the zip rules (build.mjs)', () => {
  const forbidden = (entry: string) => FORBIDDEN.some((re) => re.test(entry))

  it('allow only the linux-arm64 sharp packages', () => {
    for (const ok of [
      'node_modules/@img/sharp-linux-arm64/lib/sharp-linux-arm64.node',
      'node_modules/@img/sharp-libvips-linux-arm64/lib/libvips-cpp.so.8',
      'node_modules/sharp/lib/index.js',
      'node_modules/@aws-sdk/client-s3/package.json',
    ]) {
      expect(forbidden(ok), ok).toBe(false)
    }
  })

  it('reject every other platform and libc build', () => {
    for (const platform of ['linux-x64', 'linux-arm', 'linux-s390x', 'linux-ppc64', 'linuxmusl-x64', 'linuxmusl-arm64', 'wasm32', 'darwin-arm64', 'darwin-x64', 'win32-x64', 'win32-arm64', 'win32-ia32']) {
      expect(forbidden(`node_modules/@img/sharp-${platform}/lib/x.node`), `sharp-${platform}`).toBe(true)
      expect(forbidden(`node_modules/@img/sharp-libvips-${platform}/lib/x`), `sharp-libvips-${platform}`).toBe(true)
    }
    expect(forbidden('node_modules/@img/sharp-linux-arm64-extra/x')).toBe(true)
  })

  it('require the arm64 packages and sharp', () => {
    expect(REQUIRED).toEqual([
      'node_modules/@img/sharp-linux-arm64/',
      'node_modules/@img/sharp-libvips-linux-arm64/',
      'node_modules/sharp/',
    ])
  })
})
