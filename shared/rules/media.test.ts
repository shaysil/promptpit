import { describe, expect, it } from 'vitest'
import * as fx from './__fixtures__/media/build.ts'
import {
  altFallback,
  checkUpload,
  gridLayout,
  limitFor,
  MB,
  MEDIA_CACHE_CONTROL,
  MEDIA_LIMITS,
  mediaKey,
  singleAspect,
  sniffImage,
  thumbKey,
  uploadKey,
} from './media.ts'

/** What the server reads: the first `headBytes` bytes of the object. */
const head = (bytes: Uint8Array): Uint8Array => bytes.slice(0, MEDIA_LIMITS.headBytes)

describe('MEDIA_LIMITS (IM-spec §1, §3; MB = 1,048,576)', () => {
  it('holds the binding numbers', () => {
    expect(MB).toBe(1_048_576)
    expect(MEDIA_LIMITS).toEqual({
      maxSide: 1600,
      webpMaxBytes: 1_572_864,
      gifMaxBytes: 2_097_152,
      inputMaxBytes: 15_728_640,
      avatarSide: 256,
      personQuota: 41_943_040,
      totalCap: 4_294_967_296,
      monthlyUploads: 400,
      maxImages: 4,
      altMax: 500,
      uploadTtlSec: 600,
      headBytes: 64,
    })
    expect(MEDIA_CACHE_CONTROL).toBe('private, max-age=31536000, immutable')
  })
  it('names the bucket keys', () => {
    expect(mediaKey('abc')).toBe('media/abc')
    expect(thumbKey('abc')).toBe('thumbs/abc.webp')
    expect(uploadKey('abc')).toBe('uploads/abc')
  })
})

describe('sniffImage: WebP', () => {
  it('reads a lossy VP8 chunk', () => {
    expect(sniffImage(head(fx.webpVp8(30, 20)))).toEqual({ format: 'webp', width: 30, height: 20, animated: false })
  })
  it('reads a lossless VP8L chunk (sizes are stored minus one)', () => {
    expect(sniffImage(head(fx.webpVp8l(31, 21)))).toEqual({ format: 'webp', width: 31, height: 21, animated: false })
    expect(sniffImage(head(fx.webpVp8l(16384, 1)))).toEqual({ format: 'webp', width: 16384, height: 1, animated: false })
  })
  it('reads the canvas of a still VP8X', () => {
    expect(sniffImage(head(fx.webpVp8x(40, 30)))).toEqual({ format: 'webp', width: 40, height: 30, animated: false })
    expect(sniffImage(head(fx.webpVp8x(1600, 1200)))).toMatchObject({ width: 1600, height: 1200 })
  })
  it('reads the canvas of an animated VP8X and says it is animated', () => {
    expect(sniffImage(head(fx.webpVp8xAnimated(40, 30)))).toEqual({ format: 'webp', width: 40, height: 30, animated: true })
  })
  it('keeps only the 14 bits of a lossy size (the top 2 bits are the scale)', () => {
    const scaled = fx.webpVp8(30, 20).slice()
    scaled[27] = (scaled[27] ?? 0) | 0xc0
    scaled[29] = (scaled[29] ?? 0) | 0x40
    expect(sniffImage(head(scaled))).toMatchObject({ width: 30, height: 20 })
  })
  it('reads a 24-bit VP8X canvas', () => {
    expect(sniffImage(head(fx.webpVp8x(70_000, 1)))).toMatchObject({ width: 70_000, height: 1 })
    expect(sniffImage(head(fx.webpVp8x(16_777_216, 16_777_216)))).toMatchObject({ width: 16_777_216, height: 16_777_216 })
  })
  it('refuses a cut header: no missing byte is read as 0', () => {
    const lossless = fx.webpVp8l(31, 21)
    expect(sniffImage(lossless.slice(0, 21))).toBeNull() // RIFF....WEBPVP8L....\x2f
    expect(sniffImage(lossless.slice(0, 24))).toBeNull()
    expect(sniffImage(lossless.slice(0, 25))).toMatchObject({ width: 31, height: 21 })
    const lossy = fx.webpVp8(30, 20)
    expect(sniffImage(lossy.slice(0, 29))).toBeNull()
    expect(sniffImage(lossy.slice(0, 30))).toMatchObject({ width: 30, height: 20 })
  })
  it('refuses RIFF/WEBP with no valid chunk', () => {
    expect(sniffImage(fx.riffWebpTen())).toBeNull()
    expect(sniffImage(head(fx.riffHtml()))).toBeNull()
    const noStartCode = fx.webpVp8().slice()
    noStartCode[23] = 0
    expect(sniffImage(noStartCode)).toBeNull()
    const noLosslessSignature = fx.webpVp8l().slice()
    noLosslessSignature[20] = 0
    expect(sniffImage(noLosslessSignature)).toBeNull()
    expect(sniffImage(fx.webpVp8x().slice(0, 29))).toBeNull()
  })
})

describe('sniffImage: GIF', () => {
  it('reads the logical screen and sees the loop extension of an animated GIF', () => {
    expect(sniffImage(head(fx.gifAnimated(40, 30)))).toEqual({ format: 'gif', width: 40, height: 30, animated: true })
  })
  it('sees a second image descriptor without a loop extension', () => {
    expect(sniffImage(head(fx.gifTwoFramesNoLoop()))).toMatchObject({ format: 'gif', animated: true })
  })
  it('says a one-frame GIF is not animated', () => {
    expect(sniffImage(head(fx.gifSingle(40, 30)))).toEqual({ format: 'gif', width: 40, height: 30, animated: false })
  })
  it('refuses a GIF header put on JPEG bytes', () => {
    expect(sniffImage(head(fx.gifOnJpeg()))).toBeNull()
  })
  it('refuses a GIF cut inside its 13-byte header', () => {
    expect(sniffImage(fx.gifSingle().slice(0, 11))).toBeNull()
    expect(sniffImage(fx.gifSingle().slice(0, 12))).toBeNull()
    expect(sniffImage(fx.gifSingle().slice(0, 13))).toMatchObject({ format: 'gif', width: 40, height: 30 })
  })
  it('refuses a trailer or an unknown byte where a block should start', () => {
    const trailerOnly = fx.gifSingle().slice(0, 13 + 6 + 1) // 13-byte header, 6-byte color table, then the first block byte
    trailerOnly[19] = 0x3b
    expect(sniffImage(trailerOnly)).toBeNull()
    const unknown = fx.gifSingle().slice(0, 13 + 6 + 1)
    unknown[19] = 0x10
    expect(sniffImage(unknown)).toBeNull()
  })
  it('accepts a GIF whose first block lies past the head (large global color table) and says animated: false', () => {
    const big = fx.gifBigTable(40, 30)
    expect(sniffImage(head(big))).toEqual({ format: 'gif', width: 40, height: 30, animated: false })
    expect(sniffImage(big.slice(0, 900))).toMatchObject({ animated: true }) // seen with a longer head
  })
  it('accepts GIF87a and refuses a zero-size or cut header', () => {
    const old = fx.gifSingle().slice()
    old[4] = '7'.charCodeAt(0)
    expect(sniffImage(old)).toMatchObject({ format: 'gif' })
    expect(sniffImage(fx.gifSingle(0, 0))).toBeNull()
    expect(sniffImage(fx.gifSingle().slice(0, 8))).toBeNull()
  })
})

describe('sniffImage: other formats and refusals', () => {
  it('names a PNG (and an APNG)', () => {
    expect(sniffImage(head(fx.png(64, 48)))).toEqual({ format: 'png', width: 64, height: 48, animated: false })
    expect(sniffImage(head(fx.apng(64, 48)))).toMatchObject({ format: 'png', animated: true })
  })
  it('names a JPEG and reads its frame size', () => {
    expect(sniffImage(head(fx.jpeg(50, 40)))).toEqual({ format: 'jpeg', width: 50, height: 40, animated: false })
  })
  it('says a JPEG is a JPEG when its frame header lies beyond the head (size 0 x 0)', () => {
    expect(sniffImage(head(fx.jpegLongExif()))).toEqual({ format: 'jpeg', width: 0, height: 0, animated: false })
  })
  it('returns the 0 x 0 JPEG when the frame header is cut off by the end of the head', () => {
    const cut = fx.jpeg(50, 40).slice(0, 2 + 18 + 6) // the SOF marker and length are there, its sizes are not
    expect(sniffImage(cut)).toEqual({ format: 'jpeg', width: 0, height: 0, animated: false })
  })
  it.each([
    ['SVG', fx.svg()],
    ['HTML', fx.html()],
    ['empty', new Uint8Array(0)],
    ['one byte', Uint8Array.of(0x47)],
    ['zeros', new Uint8Array(64)],
  ])('returns null for %s', (_name, bytes) => {
    expect(sniffImage(head(bytes))).toBeNull()
  })
  it('does not read the declared type or a name: a PNG is a PNG whatever it is called', () => {
    expect(sniffImage(head(fx.png()))?.format).toBe('png')
  })
})

describe('limitFor', () => {
  it('gives 1.5 MB to WebP and 2 MB to a post GIF', () => {
    expect(limitFor('post', 'image/webp')).toBe(1.5 * MB)
    expect(limitFor('avatar', 'image/webp')).toBe(1.5 * MB)
    expect(limitFor('post', 'image/gif')).toBe(2 * MB)
  })
  it('gives an avatar GIF no room', () => {
    expect(limitFor('avatar', 'image/gif')).toBe(0)
  })
  it('treats a chat message image like a post image (RC.4)', () => {
    expect(limitFor('message', 'image/webp')).toBe(1.5 * MB)
    expect(limitFor('message', 'image/gif')).toBe(2 * MB)
    expect(checkUpload({ kind: 'message', mime: 'image/webp', bytes: 1000, width: 1600, height: 900 })).toBeNull()
    expect(checkUpload({ kind: 'message', mime: 'image/webp', bytes: 1000, width: 1601, height: 900 })).toBe('bad_dimensions')
  })
})

describe('checkUpload (IM-spec "Upload, check and read" steps 1 and 3)', () => {
  const post = { kind: 'post', mime: 'image/webp', bytes: 100_000, width: 1600, height: 1200 } as const
  it('allows a post WebP, a post GIF and an avatar WebP at their limits', () => {
    expect(checkUpload(post)).toBeNull()
    expect(checkUpload({ ...post, bytes: 1.5 * MB, width: 1600, height: 1600 })).toBeNull()
    expect(checkUpload({ ...post, mime: 'image/gif', bytes: 2 * MB })).toBeNull()
    expect(checkUpload({ kind: 'avatar', mime: 'image/webp', bytes: 20_000, width: 256, height: 256 })).toBeNull()
  })
  it('refuses a side over 1600 px', () => {
    expect(checkUpload({ ...post, width: 1601 })).toBe('bad_dimensions')
    expect(checkUpload({ ...post, height: 1601 })).toBe('bad_dimensions')
  })
  it('limits the sides of a GIF to 1600 px like a WebP (the spec gives GIFs no larger size), and its bytes to 2 MB', () => {
    expect(checkUpload({ ...post, mime: 'image/gif', bytes: 1 * MB, width: 1600, height: 1600 })).toBeNull()
    expect(checkUpload({ ...post, mime: 'image/gif', bytes: 1 * MB, width: 1601, height: 500 })).toBe('bad_dimensions')
    expect(checkUpload({ ...post, mime: 'image/gif', bytes: 1 * MB, width: 500, height: 65535 })).toBe('bad_dimensions')
    expect(checkUpload({ ...post, mime: 'image/gif', bytes: 1 * MB, width: 65535, height: 65535 })).toBe('bad_dimensions')
    expect(checkUpload({ ...post, mime: 'image/gif', bytes: 1 * MB, width: 0, height: 500 })).toBe('bad_dimensions')
    expect(checkUpload({ ...post, mime: 'image/gif', bytes: 2 * MB + 1, width: 1000, height: 500 })).toBe('too_large')
  })
  it('refuses a PNG-sized width (0xFFFFFFFF) as bad_dimensions', () => {
    const huge = sniffImage(head(fx.png(0xffffffff, 1)))
    expect(huge).toMatchObject({ format: 'png', width: 0xffffffff })
    expect(checkUpload({ ...post, width: huge?.width ?? 0 })).toBe('bad_dimensions')
  })
  it('refuses a side that is not a whole number of at least 1', () => {
    for (const bad of [0, -5, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(checkUpload({ ...post, width: bad })).toBe('bad_dimensions')
      expect(checkUpload({ ...post, height: bad })).toBe('bad_dimensions')
    }
  })
  it('refuses too many bytes: WebP over 1.5 MB, GIF over 2 MB', () => {
    expect(checkUpload({ ...post, bytes: 1.5 * MB + 1 })).toBe('too_large')
    expect(checkUpload({ ...post, mime: 'image/gif', bytes: 2 * MB + 1 })).toBe('too_large')
  })
  it('requires an avatar of exactly 256 x 256', () => {
    const avatar = { kind: 'avatar', mime: 'image/webp', bytes: 20_000, width: 256, height: 256 } as const
    expect(checkUpload({ ...avatar, height: 255 })).toBe('bad_dimensions')
    expect(checkUpload({ ...avatar, width: 257 })).toBe('bad_dimensions')
    expect(checkUpload({ ...avatar, bytes: 1.5 * MB + 1 })).toBe('too_large')
  })
  it('refuses an avatar GIF and every type but WebP and GIF', () => {
    expect(checkUpload({ kind: 'avatar', mime: 'image/gif', bytes: 1000, width: 256, height: 256 })).toBe('bad_type')
    for (const mime of ['image/png', 'image/jpeg', 'image/svg+xml', 'text/html', 'IMAGE/WEBP', '']) {
      expect(checkUpload({ ...post, mime })).toBe('bad_type')
    }
  })
  it('refuses a size of no bytes (or not a whole number) as bad_type, before the dimensions', () => {
    for (const bytes of [0, -1, 1.5, Number.NaN]) expect(checkUpload({ ...post, bytes, width: 5000 })).toBe('bad_type')
  })
  it('reports the type before the dimensions and the dimensions before the size', () => {
    expect(checkUpload({ ...post, mime: 'image/png', width: 5000, bytes: 99 * MB })).toBe('bad_type')
    expect(checkUpload({ ...post, width: 5000, bytes: 99 * MB })).toBe('bad_dimensions')
  })
})

describe('gridLayout (IM-spec §1)', () => {
  it('maps 1 to 4 images to a layout', () => {
    expect([1, 2, 3, 4].map(gridLayout)).toEqual(['single', 'pair', 'one-two', 'quad'])
  })
  it('clamps outside 1 to 4', () => {
    expect([0, -1, 5, 9].map(gridLayout)).toEqual(['single', 'single', 'quad', 'quad'])
  })
})

describe('singleAspect', () => {
  it('clamps a tall image to 4:5 and a wide one to 16:9', () => {
    expect(singleAspect(100, 1000)).toBe(0.8)
    expect(singleAspect(1000, 100)).toBe(16 / 9)
  })
  it('keeps a ratio inside the range', () => {
    expect(singleAspect(1200, 800)).toBe(1.5)
    expect(singleAspect(500, 500)).toBe(1)
    expect(singleAspect(4, 5)).toBe(0.8)
  })
  it('falls back to a square for a missing size', () => {
    expect(singleAspect(0, 100)).toBe(1)
    expect(singleAspect(100, Number.NaN)).toBe(1)
  })
})

describe('altFallback', () => {
  it('gives the i18n key and its values, 1-based', () => {
    expect(altFallback(2, 3, 'Omar Haddad')).toEqual({ key: 'media.altFallback', index: 2, total: 3, name: 'Omar Haddad' })
  })
})
