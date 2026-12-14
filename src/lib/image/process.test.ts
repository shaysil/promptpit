import { MEDIA_LIMITS, MB } from '@shared/rules/media.ts'
import { describe, expect, it, vi } from 'vitest'
import animatedGifUrl from '../../../tests/e2e/fixtures/images/animated.gif?inline'
import oneFrameGifUrl from '../../../tests/e2e/fixtures/images/one-frame.gif?inline'
import { centerCrop, clampCrop } from './crop.ts'
import { countGifFrames } from './gif.ts'
import { ImageError, processImage } from './process.ts'
import { encodeUnderLimit, fitWithin } from './render.ts'

const bytesOf = (dataUrl: string): Uint8Array => Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(',') + 1)), (c) => c.charCodeAt(0))
const animatedGif = bytesOf(animatedGifUrl)
const oneFrameGif = bytesOf(oneFrameGifUrl)
// The same header as tests/e2e/fixtures/images/sample.heic: an ISO-BMFF `ftyp` box with the brand `heic`.
const heic = Uint8Array.from([0, 0, 0, 24, ...[...'ftypheic'].map((c) => c.charCodeAt(0)), 0, 0, 0, 0, ...new Array(40).fill(0)])

/** The small animated GIF with a comment extension of `extra` bytes put before its trailer: still a valid GIF. */
function padGif(gif: Uint8Array, extra: number): Uint8Array {
  const out = new Uint8Array(gif.length + 2 + Math.ceil(extra / 255) * 256 + 1)
  out.set(gif.subarray(0, gif.length - 1)) // everything but the trailer 0x3b
  let at = gif.length - 1
  out[at++] = 0x21
  out[at++] = 0xfe
  for (let left = extra; left > 0; left -= 255) {
    out[at++] = Math.min(255, left)
    at += Math.min(255, left)
  }
  out[at++] = 0
  out[at++] = 0x3b
  return out.subarray(0, at)
}

const bytesInBlob = (blob: Blob): Promise<number[]> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(Array.from(new Uint8Array(reader.result as ArrayBuffer)))
    reader.onerror = () => reject(reader.error)
    reader.readAsArrayBuffer(blob)
  })

const code = async (promise: Promise<unknown>): Promise<string | null> => {
  try {
    await promise
    return null
  } catch (error) {
    return error instanceof ImageError ? error.code : `other: ${String(error)}`
  }
}

describe('processImage refusals', () => {
  it('refuses HEIC by its bytes, whatever the file says', async () => {
    const file = new File([heic.slice()], 'photo.jpg', { type: 'image/jpeg' })
    expect(await code(processImage(file, 'post'))).toBe('unsupported')
  })

  it('refuses text, an empty file and an SVG', async () => {
    for (const text of ['hello', '', '<svg xmlns="http://www.w3.org/2000/svg"/>']) {
      expect(await code(processImage(new File([text], 'x.png', { type: 'image/png' }), 'post'))).toBe('unsupported')
    }
  })

  it('refuses a file over 15 MB before it reads any byte of it', async () => {
    const big = new Uint8Array(16 * MB)
    big.set([0xff, 0xd8, 0xff, 0xe0])
    const file = new File([big], 'big.jpg', { type: 'image/jpeg' })
    const slice = vi.spyOn(file, 'slice')
    const arrayBuffer = vi.spyOn(file, 'arrayBuffer')
    const readAs = vi.spyOn(FileReader.prototype, 'readAsArrayBuffer')
    expect(await code(processImage(file, 'post'))).toBe('too_large_input')
    expect(slice).not.toHaveBeenCalled()
    expect(arrayBuffer).not.toHaveBeenCalled()
    expect(readAs).not.toHaveBeenCalled()
    readAs.mockRestore()
  })

  it('refuses an animated GIF over 2 MB', async () => {
    const gif = padGif(animatedGif, 2.5 * MB)
    expect(gif.length).toBeGreaterThan(2.4 * MB)
    expect(countGifFrames(gif)).toBe(2)
    expect(await code(processImage(new File([gif.slice()], 'a.gif', { type: 'image/gif' }), 'post'))).toBe('gif_too_large')
  })

  it('refuses an animated GIF with a side over 1600 px (the server refuses it too), and keeps one at 1600', async () => {
    const sized = (w: number, h: number) => {
      const gif = animatedGif.slice()
      gif[6] = w & 0xff
      gif[7] = w >> 8
      gif[8] = h & 0xff
      gif[9] = h >> 8
      return new File([gif], 'a.gif', { type: 'image/gif' })
    }
    expect(await code(processImage(sized(5000, 48), 'post'))).toBe('gif_too_wide')
    expect(await code(processImage(sized(1601, 48), 'post'))).toBe('gif_too_wide')
    expect(await code(processImage(sized(64, 1601), 'post'))).toBe('gif_too_wide')
    expect(await code(processImage(sized(65535, 65535), 'post'))).toBe('gif_too_wide')
    const kept = await processImage(sized(MEDIA_LIMITS.maxSide, MEDIA_LIMITS.maxSide), 'post')
    expect(kept).toMatchObject({ mime: 'image/gif', width: 1600, height: 1600 })
  })
})

describe('processImage animated GIF', () => {
  it('keeps an animated GIF in a message too, and refuses an oversized one, as for a post', async () => {
    const kept = await processImage(new File([animatedGif.slice()], 'a.gif', { type: 'image/gif' }), 'message')
    expect(kept).toMatchObject({ mime: 'image/gif', width: 64, height: 48 })
    const big = padGif(animatedGif, 2.5 * MB)
    expect(await code(processImage(new File([big.slice()], 'a.gif', { type: 'image/gif' }), 'message'))).toBe('gif_too_large')
  })

  it('keeps an animated GIF of 2 MB or less byte for byte', async () => {
    const result = await processImage(new File([animatedGif.slice()], 'a.gif', { type: 'image/gif' }), 'post')
    expect(result.mime).toBe('image/gif')
    expect([result.width, result.height]).toEqual([64, 48])
    expect(result.blob.size).toBe(animatedGif.length)
    expect(result.blob.type).toBe('image/gif')
    expect(await bytesInBlob(result.blob)).toEqual(Array.from(animatedGif))
  })

  it('counts frames over the whole file, not the head', () => {
    expect(countGifFrames(oneFrameGif)).toBe(1)
    expect(countGifFrames(animatedGif)).toBe(2)
    expect(countGifFrames(padGif(oneFrameGif, 100_000))).toBe(1)
    expect(countGifFrames(new Uint8Array(5))).toBe(0)
    expect(countGifFrames(animatedGif.subarray(0, 40))).toBeLessThan(2) // cut off: the frames seen so far
  })
})

describe('clampCrop', () => {
  it('keeps the box inside the image', () => {
    expect(clampCrop({ x: -50, y: -9, size: 100 }, 400, 300, 1)).toEqual({ x: 0, y: 0, size: 100 })
    expect(clampCrop({ x: 390, y: 290, size: 100 }, 400, 300, 1)).toEqual({ x: 300, y: 200, size: 100 })
  })

  it('caps the size by the short side divided by the zoom, and at least 1 px', () => {
    expect(clampCrop({ x: 0, y: 0, size: 900 }, 400, 300, 1).size).toBe(300)
    expect(clampCrop({ x: 0, y: 0, size: 900 }, 400, 300, 2).size).toBe(150)
    expect(clampCrop({ x: 0, y: 0, size: 0 }, 400, 300, 1).size).toBe(1)
    expect(clampCrop({ x: 0, y: 0, size: 100 }, 400, 300, 0.2).size).toBe(100) // zoom below 1 counts as 1
  })

  it('survives NaN and an empty image', () => {
    expect(clampCrop({ x: NaN, y: NaN, size: NaN }, 400, 300, NaN)).toEqual({ x: 0, y: 0, size: 300 })
    expect(clampCrop({ x: 1, y: 1, size: 1 }, 0, 0, 1)).toEqual({ x: 0, y: 0, size: 0 })
  })

  it('always lands inside, for any input', () => {
    for (const [x, y, size, zoom] of [[-1e9, 1e9, 1e9, 3], [5.5, 7.5, 33.3, 1.5], [1e9, -1e9, 2, 100]] as const) {
      const box = clampCrop({ x, y, size }, 640, 480, zoom)
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.y).toBeGreaterThanOrEqual(0)
      expect(box.x + box.size).toBeLessThanOrEqual(640)
      expect(box.y + box.size).toBeLessThanOrEqual(480)
    }
  })

  it('centers the default avatar crop on the short side', () => {
    expect(centerCrop(400, 300)).toEqual({ x: 50, y: 0, size: 300 })
    expect(centerCrop(300, 400)).toEqual({ x: 0, y: 50, size: 300 })
  })
})

describe('scaling and the output limit', () => {
  it('scales the longest side to 1600 and never upscales', () => {
    expect(fitWithin(4000, 3000, MEDIA_LIMITS.maxSide)).toEqual({ width: 1600, height: 1200 })
    expect(fitWithin(3000, 4000, MEDIA_LIMITS.maxSide)).toEqual({ width: 1200, height: 1600 })
    expect(fitWithin(300, 200, MEDIA_LIMITS.maxSide)).toEqual({ width: 300, height: 200 })
    expect(fitWithin(20000, 10, MEDIA_LIMITS.maxSide)).toEqual({ width: 1600, height: 1 })
  })

  const webp = (bytes: number) => new Blob([new Uint8Array(bytes)], { type: 'image/webp' })

  it('takes the first encode within 1.5 MB, else retries once at a lower quality', async () => {
    const tried: number[] = []
    const blob = await encodeUnderLimit(async (q) => (tried.push(q), webp(q > 0.7 ? 2 * MB : 1 * MB)))
    expect(tried).toEqual([0.82, 0.6])
    expect(blob.size).toBe(1 * MB)
    tried.length = 0
    await encodeUnderLimit(async (q) => (tried.push(q), webp(10)))
    expect(tried).toEqual([0.82])
  })

  it('refuses after the retry, when the browser does not encode WebP, and when the encode fails', async () => {
    expect(await code(encodeUnderLimit(async () => webp(2 * MB)))).toBe('too_large_output')
    expect(await code(encodeUnderLimit(async () => new Blob([new Uint8Array(5)], { type: 'image/png' })))).toBe('no_webp_encoder')
    expect(await code(encodeUnderLimit(async () => null))).toBe('no_webp_encoder')
    expect(await code(encodeUnderLimit(async () => Promise.reject(new Error('x'))))).toBe('encode_failed')
  })
})
