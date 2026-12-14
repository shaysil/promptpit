// processImage and render with the browser image APIs mocked: failure paths a real Chromium does not give on demand
// (a rejected encode, a PNG answer from a canvas, a worker that cannot start). The real thing is in
// tests/e2e/image-pipeline.spec.ts.
import { MB } from '@shared/rules/media.ts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { decodeSizeFor, pngMayRotate } from './decode-size.ts'
import animatedGifUrl from '../../../tests/e2e/fixtures/images/animated.gif?inline'

type Blobber = (options: { type: string; quality: number }) => Promise<Blob>
const webp = (bytes = 100) => new Blob([new Uint8Array(bytes)], { type: 'image/webp' })

let encoder: Blobber
let draw: () => void
let hasContext: boolean
const canvases: FakeCanvas[] = []
class FakeCanvas {
  width: number
  height: number
  constructor(width: number, height: number) {
    this.width = width
    this.height = height
    canvases.push(this)
  }
  getContext() {
    return hasContext ? { drawImage: () => draw() } : null
  }
  convertToBlob(options: { type: string; quality: number }) {
    return encoder(options)
  }
}
const bitmap = { width: 400, height: 300, close: vi.fn() }
let decodeMock: ReturnType<typeof vi.fn>

const jpeg = () => new File([Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, ...new Array(60).fill(0)])], 'a.jpg', { type: 'image/jpeg' })
const errorCode = async (promise: Promise<unknown>): Promise<unknown> => {
  try {
    await promise
    return null
  } catch (error) {
    return (error as { code?: unknown }).code ?? String(error)
  }
}
/** A fresh module graph: the WebP probe is cached per module. */
const load = async () => ({ ...(await import('./process.ts')), ...(await import('./render.ts')) })

beforeEach(() => {
  vi.resetModules()
  canvases.length = 0
  encoder = async () => webp()
  draw = () => {}
  hasContext = true
  decodeMock = vi.fn(async () => bitmap)
  vi.stubGlobal('OffscreenCanvas', FakeCanvas)
  vi.stubGlobal('createImageBitmap', decodeMock)
})
afterEach(() => vi.unstubAllGlobals())

describe('render failures become ImageError', () => {
  it('a rejected convertToBlob is encode_failed', async () => {
    const { render } = await load()
    encoder = async () => Promise.reject(new DOMException('no memory', 'EncodingError'))
    expect(await errorCode(render({ file: jpeg(), kind: 'post' }))).toBe('encode_failed')
  })

  it('a failed draw and a missing 2d context are encode_failed', async () => {
    const { render } = await load()
    draw = () => {
      throw new RangeError('too big')
    }
    expect(await errorCode(render({ file: jpeg(), kind: 'post' }))).toBe('encode_failed')
    hasContext = false
    expect(await errorCode(render({ file: jpeg(), kind: 'post' }))).toBe('encode_failed')
  })

  it('an undecodable file is unsupported', async () => {
    const { render } = await load()
    decodeMock.mockRejectedValue(new DOMException('bad', 'InvalidStateError'))
    expect(await errorCode(render({ file: jpeg(), kind: 'post' }))).toBe('unsupported')
  })

  it('retries the decode once without options on a TypeError, and only then', async () => {
    const { render } = await load()
    decodeMock.mockRejectedValueOnce(new TypeError('options')).mockResolvedValueOnce(bitmap)
    expect(await render({ file: jpeg(), kind: 'post' })).toMatchObject({ width: 400, height: 300 })
    expect(decodeMock).toHaveBeenCalledTimes(2)
    expect(decodeMock.mock.calls[1]).toHaveLength(1)
    decodeMock.mockReset().mockRejectedValue(new DOMException('bad', 'InvalidStateError'))
    await errorCode(render({ file: jpeg(), kind: 'post' }))
    expect(decodeMock).toHaveBeenCalledTimes(1)
  })

  it('empties the canvas after the encode', async () => {
    const { render } = await load()
    await render({ file: jpeg(), kind: 'post' })
    expect([canvases[0]!.width, canvases[0]!.height]).toEqual([0, 0])
  })

  it('a still over 1.5 MB twice is too_large_output; the retry quality is lower', async () => {
    const { render } = await load()
    const qualities: number[] = []
    encoder = async ({ quality }) => (qualities.push(quality), webp(2 * MB))
    expect(await errorCode(render({ file: jpeg(), kind: 'post' }))).toBe('too_large_output')
    expect(qualities).toEqual([0.82, 0.6])
  })
})

describe('the WebP encoder probe', () => {
  it('refuses a still image at once when the canvas answers PNG, before it decodes anything', async () => {
    const { processImage } = await load()
    encoder = async () => new Blob([new Uint8Array(5)], { type: 'image/png' })
    expect(await errorCode(processImage(jpeg(), 'post'))).toBe('no_webp_encoder')
    expect(decodeMock).not.toHaveBeenCalled()
  })

  it('is asked once and the answer is cached', async () => {
    const { processImage, canEncodeWebp } = await load()
    const asked = vi.fn(encoder)
    encoder = asked
    await processImage(jpeg(), 'post')
    await processImage(jpeg(), 'post')
    expect(await canEncodeWebp()).toBe(true)
    // 1 probe + 1 encode for each of the 2 images.
    expect(asked.mock.calls.filter(([o]) => o.quality === undefined)).toHaveLength(1)
  })

  it('does not stop an animated GIF, which needs no encoder', async () => {
    const { processImage } = await load()
    encoder = async () => new Blob([new Uint8Array(5)], { type: 'image/png' })
    const gif = Uint8Array.from(atob(animatedGifUrl.slice(animatedGifUrl.indexOf(',') + 1)), (c) => c.charCodeAt(0))
    expect(await processImage(new File([gif], 'a.gif'), 'post')).toMatchObject({ mime: 'image/gif' })
  })

  it('a canvas that throws or answers null is no encoder; the toDataURL fallback is used without OffscreenCanvas', async () => {
    let { canEncodeWebp } = await load()
    encoder = async () => Promise.reject(new Error('x'))
    expect(await canEncodeWebp()).toBe(false)
    vi.resetModules()
    vi.stubGlobal('OffscreenCanvas', undefined)
    const dataUrl = vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/webp;base64,AAAA')
    ;({ canEncodeWebp } = await load())
    expect(await canEncodeWebp()).toBe(true)
    dataUrl.mockReturnValue('data:image/png;base64,AAAA')
    vi.resetModules()
    ;({ canEncodeWebp } = await load())
    expect(await canEncodeWebp()).toBe(false)
    dataUrl.mockRestore()
  })
})

describe('the worker', () => {
  type Behaviour = 'ok' | 'imageError' | 'error' | 'messageerror' | 'throws'
  const started: FakeWorker[] = []
  let behaviour: Behaviour
  class FakeWorker {
    onmessage: ((event: MessageEvent) => void) | null = null
    onerror: (() => void) | null = null
    onmessageerror: (() => void) | null = null
    terminate = vi.fn()
    constructor() {
      if (behaviour === 'throws') throw new Error('no worker')
      started.push(this)
    }
    postMessage() {
      queueMicrotask(() => {
        if (behaviour === 'ok') this.onmessage?.({ data: { ok: true, blob: webp(), width: 400, height: 300 } } as MessageEvent)
        if (behaviour === 'imageError') this.onmessage?.({ data: { ok: false, code: 'encode_failed' } } as MessageEvent)
        if (behaviour === 'error') this.onerror?.()
        if (behaviour === 'messageerror') this.onmessageerror?.()
      })
    }
  }
  beforeEach(() => {
    started.length = 0
    vi.stubGlobal('Worker', FakeWorker)
  })

  it('does the work in the worker and ends it', async () => {
    behaviour = 'ok'
    const { processImage } = await load()
    expect(await processImage(jpeg(), 'post')).toMatchObject({ mime: 'image/webp', width: 400, height: 300 })
    expect(decodeMock).not.toHaveBeenCalled()
    expect(started[0]!.terminate).toHaveBeenCalled()
  })

  it('an ImageError from the worker is thrown as it is, and the work is not redone on the main thread', async () => {
    behaviour = 'imageError'
    const { processImage } = await load()
    expect(await errorCode(processImage(jpeg(), 'post'))).toBe('encode_failed')
    expect(decodeMock).not.toHaveBeenCalled()
  })

  it.each(['throws', 'error', 'messageerror'] as const)('a worker that cannot run (%s) falls back to the main thread', async (how) => {
    behaviour = how
    const { processImage } = await load()
    expect(await processImage(jpeg(), 'post')).toMatchObject({ mime: 'image/webp' })
    expect(decodeMock).toHaveBeenCalledTimes(1)
  })
})

describe('decoding at the target size', () => {
  const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]
  const chunk = (type: string, data: number[] = []) => [...be32(data.length), ...[...type].map((c) => c.charCodeAt(0)), ...data, 0, 0, 0, 0]
  const png = (width: number, height: number, ...before: number[][]) =>
    Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...chunk('IHDR', [...be32(width), ...be32(height), 8, 6, 0, 0, 0]), ...before.flat(), ...chunk('IDAT', [1, 2, 3])])

  it('a big PNG is decoded at 1600 x 1200 and drawn 1:1', async () => {
    const { processImage } = await load()
    vi.stubGlobal('Worker', undefined)
    decodeMock.mockResolvedValue({ width: 1600, height: 1200, close: vi.fn() })
    const out = await processImage(new File([png(4000, 3000)], 'big.png'), 'post')
    expect(decodeMock.mock.calls[0]![1]).toMatchObject({ resizeWidth: 1600, resizeHeight: 1200 })
    expect([out.width, out.height]).toEqual([1600, 1200])
  })

  it('a small PNG, an avatar and a PNG with eXIf are decoded at full size', async () => {
    const { processImage } = await load()
    vi.stubGlobal('Worker', undefined)
    await processImage(new File([png(800, 600)], 'a.png'), 'post')
    await processImage(new File([png(4000, 3000)], 'b.png'), 'avatar')
    await processImage(new File([png(4000, 3000, chunk('eXIf', [1, 2]))], 'c.png'), 'post')
    for (const call of decodeMock.mock.calls) expect(call[1]).not.toHaveProperty('resizeWidth')
  })

  it('never for a JPEG', async () => {
    const { processImage } = await load()
    vi.stubGlobal('Worker', undefined)
    await processImage(jpeg(), 'post')
    expect(decodeMock.mock.calls[0]![1]).not.toHaveProperty('resizeWidth')
  })

  it('decodeSizeFor and pngMayRotate', () => {
    expect(pngMayRotate(png(10, 10))).toBe(false)
    expect(pngMayRotate(png(10, 10, chunk('eXIf')))).toBe(true)
    expect(pngMayRotate(png(10, 10).subarray(0, 40))).toBe(true) // cut before IDAT: cannot tell
    const webpHead = (flags: number) => Uint8Array.from([...'RIFF'].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 0], [...'WEBPVP8X'].map((c) => c.charCodeAt(0)), [10, 0, 0, 0, flags, 0, 0, 0, 0x9f, 0x0f, 0, 0xff, 0x0b, 0]))
    const sniffed = { format: 'webp', width: 4000, height: 3000, animated: false } as const
    expect(decodeSizeFor(sniffed, 'post', webpHead(0))).toEqual({ width: 1600, height: 1200 })
    expect(decodeSizeFor(sniffed, 'post', webpHead(0x08))).toBeUndefined()
    expect(decodeSizeFor({ ...sniffed, animated: true }, 'post', webpHead(0))).toBeUndefined()
    expect(decodeSizeFor({ ...sniffed, width: 1000, height: 800 }, 'post', webpHead(0))).toBeUndefined()
    expect(decodeSizeFor({ ...sniffed, format: 'jpeg' }, 'post', webpHead(0))).toBeUndefined()
    // A message image takes the post pipeline (RC-spec §4); an avatar does not.
    expect(decodeSizeFor(sniffed, 'message', webpHead(0))).toEqual({ width: 1600, height: 1200 })
    expect(decodeSizeFor(sniffed, 'avatar', webpHead(0))).toBeUndefined()
  })
})
