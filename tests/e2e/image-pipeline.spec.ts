// IM.13: the device image pipeline (IM-spec §1) in a real Chromium: createImageBitmap, OffscreenCanvas, WebP encoding
// and the worker. The page loads the module from the Vite dev server (`/src/lib/image/process.ts`); no route is added.
// The big inputs are made here, never committed (fixtures/images/README.md).
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Page } from '@playwright/test'
import { expect, test } from './fixtures.ts'

const MB = 1_048_576
const fixture = (name: string): Buffer => readFileSync(fileURLToPath(new URL(`./fixtures/images/${name}`, import.meta.url)))

/** The input of one run: bytes sent from here, or a picture drawn in the page. */
type Source =
  | { from: 'bytes'; b64: string; name: string }
  | { from: 'png'; width: number; height: number }
  | { from: 'zeros'; size: number }
type Outcome = {
  ok: boolean
  code?: string
  mime?: string
  width?: number
  height?: number
  size?: number
  b64?: string
  bitmap?: [number, number]
  /** RGB of two pixels of the output: near the top-left and near the top-right corner. */
  topLeft?: number[]
  topRight?: number[]
}

const bytes = (name: string): Source => ({ from: 'bytes', b64: fixture(name).toString('base64'), name })

async function run(page: Page, source: Source, kind: 'post' | 'avatar', crop?: { x: number; y: number; size: number }): Promise<Outcome> {
  return page.evaluate(
    async ({ source, kind, crop }) => {
      const load = new Function('url', 'return import(url)') as (
        url: string,
      ) => Promise<{
        processImage(
          file: File,
          kind: 'post' | 'avatar',
          crop?: { x: number; y: number; size: number },
        ): Promise<{ blob: Blob; mime: string; width: number; height: number }>
      }>
      const { processImage } = await load('/src/lib/image/process.ts')
      let file: File
      if (source.from === 'bytes') {
        file = new File([Uint8Array.from(atob(source.b64), (c) => c.charCodeAt(0))], source.name)
      } else if (source.from === 'zeros') {
        const data = new Uint8Array(source.size)
        data.set([0xff, 0xd8, 0xff, 0xe0])
        file = new File([data], 'huge.jpg', { type: 'image/jpeg' })
      } else {
        // A smooth picture with a few shapes: it compresses well, like a screenshot.
        const canvas = new OffscreenCanvas(source.width, source.height)
        const g = canvas.getContext('2d')!
        const gradient = g.createLinearGradient(0, 0, source.width, source.height)
        gradient.addColorStop(0, '#2060d0')
        gradient.addColorStop(1, '#f0a030')
        g.fillStyle = gradient
        g.fillRect(0, 0, source.width, source.height)
        g.fillStyle = '#ffffff'
        g.fillRect(source.width / 8, source.height / 8, source.width / 4, source.height / 4)
        g.fillStyle = '#d02020'
        g.beginPath()
        g.arc(source.width * 0.7, source.height * 0.6, source.height / 5, 0, 2 * Math.PI)
        g.fill()
        file = new File([await canvas.convertToBlob({ type: 'image/png' })], 'big.png', { type: 'image/png' })
      }
      try {
        const out = await processImage(file, kind, crop)
        const buffer = new Uint8Array(await out.blob.arrayBuffer())
        let binary = ''
        for (let i = 0; i < buffer.length; i += 0x8000) binary += String.fromCharCode(...buffer.subarray(i, i + 0x8000))
        const result: Outcome = { ok: true, mime: out.mime, width: out.width, height: out.height, size: out.blob.size, b64: btoa(binary) }
        if (out.mime === 'image/webp') {
          const bitmap = await createImageBitmap(out.blob)
          result.bitmap = [bitmap.width, bitmap.height]
          const surface = document.createElement('canvas') // not OffscreenCanvas: one test removes it
          surface.width = bitmap.width
          surface.height = bitmap.height
          const probe = surface.getContext('2d')!
          probe.drawImage(bitmap, 0, 0)
          result.topLeft = [...probe.getImageData(20, 20, 1, 1).data]
          result.topRight = [...probe.getImageData(bitmap.width - 20, 20, 1, 1).data]
        }
        return result
      } catch (error) {
        return { ok: false, code: (error as { code?: string }).code ?? String(error) }
      }
    },
    { source, kind, crop },
  )
}

/** The chunk types of a WebP file, in order (RIFF: 4-byte type, 4-byte little-endian size, data padded to even). */
function webpChunks(file: Buffer): string[] {
  expect(file.toString('latin1', 0, 4)).toBe('RIFF')
  expect(file.toString('latin1', 8, 12)).toBe('WEBP')
  expect(file.readUInt32LE(4) + 8).toBe(file.length)
  const types: string[] = []
  for (let at = 12; at + 8 <= file.length; ) {
    types.push(file.toString('latin1', at, at + 4))
    at += 8 + file.readUInt32LE(at + 4) + (file.readUInt32LE(at + 4) % 2)
  }
  return types
}

/** The animated GIF with a GIF comment extension of `extra` bytes before its trailer: valid, 2 frames, bigger. */
function padGif(gif: Buffer, extra: number): Buffer {
  const parts: Buffer[] = [gif.subarray(0, gif.length - 1), Buffer.from([0x21, 0xfe])]
  for (let left = extra; left > 0; left -= 255) {
    const n = Math.min(255, left)
    parts.push(Buffer.from([n]), Buffer.alloc(n, 0x61))
  }
  parts.push(Buffer.from([0, 0x3b]))
  return Buffer.concat(parts)
}

test.describe('device image pipeline', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/')
  })

  test('an orientation-6 JPEG with GPS comes out upright, as a WebP with no EXIF or XMP chunk', async ({ page }) => {
    const workers: string[] = []
    page.on('worker', (worker) => workers.push(worker.url()))
    const input = fixture('rotated-gps.jpg')
    expect(input.includes(Buffer.from('Exif'))).toBe(true) // the fixture does carry EXIF and XMP
    expect(input.includes(Buffer.from('http://ns.adobe.com/xap/1.0/'))).toBe(true)

    const out = await run(page, bytes('rotated-gps.jpg'), 'post')
    expect(out).toMatchObject({ ok: true, mime: 'image/webp', width: 400, height: 600, bitmap: [400, 600] })
    expect(out.width!).toBeLessThan(out.height!)
    expect(Math.max(out.width!, out.height!)).toBeLessThanOrEqual(1600)
    const file = Buffer.from(out.b64!, 'base64')
    const chunks = webpChunks(file)
    expect(chunks).not.toContain('EXIF')
    expect(chunks).not.toContain('XMP ')
    expect(file.includes(Buffer.from('FixtureCam'))).toBe(false)
    // The red block was at the stored top-left; turned 90 degrees clockwise it is at the top-right.
    const [r, g, b] = out.topRight!
    expect(r!).toBeGreaterThan(180)
    expect(g!).toBeLessThan(110)
    expect(b!).toBeLessThan(110)
    const [lr] = out.topLeft!
    expect(lr!).toBeLessThan(120)
    // The work ran in a worker where the browser has OffscreenCanvas.
    expect(workers.some((url) => url.includes('process.worker'))).toBe(true)
  })

  test('a 4000x3000 PNG becomes 1600x1200 and at most 1.5 MB of WebP', async ({ page }) => {
    const out = await run(page, { from: 'png', width: 4000, height: 3000 }, 'post')
    expect(out).toMatchObject({ ok: true, mime: 'image/webp', width: 1600, height: 1200, bitmap: [1600, 1200] })
    expect(out.size!).toBeLessThanOrEqual(1.5 * MB)
  })

  test('a small image is not upscaled', async ({ page }) => {
    const out = await run(page, { from: 'png', width: 300, height: 200 }, 'post')
    expect(out).toMatchObject({ ok: true, width: 300, height: 200 })
  })

  test('a 1-frame GIF is re-encoded as WebP', async ({ page }) => {
    const out = await run(page, bytes('one-frame.gif'), 'post')
    expect(out).toMatchObject({ ok: true, mime: 'image/webp', width: 64, height: 48 })
    expect(webpChunks(Buffer.from(out.b64!, 'base64'))).not.toContain('EXIF')
  })

  test('a small animated GIF is kept byte for byte', async ({ page }) => {
    const out = await run(page, bytes('animated.gif'), 'post')
    expect(out).toMatchObject({ ok: true, mime: 'image/gif', width: 64, height: 48 })
    expect(Buffer.from(out.b64!, 'base64').equals(fixture('animated.gif'))).toBe(true)
  })

  test('an animated GIF of 1.5 MB and 1600 px is kept byte for byte; 1601 px is refused', async ({ page }) => {
    // GIF side cap, owner decision 2026-12-13 (PLAN notes): 1600 px per side, like the server's checkUpload.
    const gif = padGif(fixture('animated.gif'), 1.5 * MB)
    gif.writeUInt16LE(1600, 6) // logical screen 1600 wide
    const out = await run(page, { from: 'bytes', b64: gif.toString('base64'), name: 'wide.gif' }, 'post')
    expect(out).toMatchObject({ ok: true, mime: 'image/gif', width: 1600 })
    expect(Buffer.from(out.b64!, 'base64').equals(gif)).toBe(true)
    gif.writeUInt16LE(1601, 6)
    const wide = await run(page, { from: 'bytes', b64: gif.toString('base64'), name: 'wider.gif' }, 'post')
    expect(wide.code).toBe('gif_too_wide')
  })

  test('refuses HEIC, an animated GIF over 2 MB and a 16 MB file', async ({ page }) => {
    expect((await run(page, bytes('sample.heic'), 'post')).code).toBe('unsupported')
    const big = padGif(fixture('animated.gif'), 2.5 * MB)
    expect(big.length).toBeGreaterThan(2.4 * MB)
    expect((await run(page, { from: 'bytes', b64: big.toString('base64'), name: 'big.gif' }, 'post')).code).toBe('gif_too_large')
    expect((await run(page, { from: 'zeros', size: 16 * MB }, 'post')).code).toBe('too_large_input')
  })

  test('an avatar is exactly 256x256 WebP, from the crop box or the centre', async ({ page }) => {
    const cropped = await run(page, { from: 'png', width: 800, height: 600 }, 'avatar', { x: 100, y: 50, size: 400 })
    expect(cropped).toMatchObject({ ok: true, mime: 'image/webp', width: 256, height: 256, bitmap: [256, 256] })
    // A box that leaves the image is moved back inside instead of failing.
    const outside = await run(page, { from: 'png', width: 800, height: 600 }, 'avatar', { x: 5000, y: -40, size: 9000 })
    expect(outside).toMatchObject({ ok: true, width: 256, height: 256, bitmap: [256, 256] })
    const centred = await run(page, bytes('rotated-gps.jpg'), 'avatar')
    expect(centred).toMatchObject({ ok: true, width: 256, height: 256, bitmap: [256, 256] })
    expect(webpChunks(Buffer.from(centred.b64!, 'base64'))).not.toContain('EXIF')
  })

  test('a file with a JPEG signature and garbage bytes is unsupported, answered from inside the worker', async ({ page }) => {
    const garbage = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), Buffer.alloc(2000, 0x5a)])
    const out = await run(page, { from: 'bytes', b64: garbage.toString('base64'), name: 'broken.jpg' }, 'post')
    expect(out).toMatchObject({ ok: false, code: 'unsupported' })
  })
})

test.describe('device image pipeline without OffscreenCanvas', () => {
  test('falls back to the main thread and a <canvas>, with the same result', async ({ page }) => {
    await page.addInitScript(() => {
      delete (globalThis as { OffscreenCanvas?: unknown }).OffscreenCanvas
    })
    const workers: string[] = []
    page.on('worker', (worker) => workers.push(worker.url()))
    await page.goto('/')
    expect(await page.evaluate(() => typeof OffscreenCanvas)).toBe('undefined')
    const out = await run(page, bytes('rotated-gps.jpg'), 'post')
    expect(out.ok, JSON.stringify(out.code)).toBe(true)
    expect(out).toMatchObject({ mime: 'image/webp', width: 400, height: 600 })
    expect(webpChunks(Buffer.from(out.b64!, 'base64'))).not.toContain('EXIF')
    expect(workers.some((url) => url.includes('process.worker'))).toBe(false)
  })
})
