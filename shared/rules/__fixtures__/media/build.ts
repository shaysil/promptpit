// Builds the tiny image fixtures of shared/rules/media.test.ts as bytes. Pure (no Node APIs), so the test can use it
// in the server and the browser typecheck. `scripts/write-media-fixtures.ts` writes the same bytes to the files in this folder.
// These are headers with minimal payloads, enough for sniffing; most are not decodable images.

const text = (s: string): number[] => [...s].map((c) => c.charCodeAt(0))
const le = (n: number, size: number): number[] => Array.from({ length: size }, (_, i) => Math.floor(n / 2 ** (8 * i)) % 256)
const be = (n: number, size: number): number[] => le(n, size).reverse()
const join = (...parts: number[][]): Uint8Array => Uint8Array.from(parts.flat())

/** A RIFF chunk: fourcc, 32-bit little-endian size, data, one pad byte when the size is odd. */
const chunk = (fourcc: string, data: number[]): number[] => [
  ...text(fourcc),
  ...le(data.length, 4),
  ...data,
  ...(data.length % 2 ? [0] : []),
]
const riffWebp = (...chunks: number[][]): Uint8Array => {
  const body = [...text('WEBP'), ...chunks.flat()]
  return join(text('RIFF'), le(body.length, 4), body)
}

const vp8Chunk = (w: number, h: number): number[] =>
  chunk('VP8 ', [0x10, 0x00, 0x00, 0x9d, 0x01, 0x2a, ...le(w, 2), ...le(h, 2), 0, 0, 0, 0])
const vp8lChunk = (w: number, h: number): number[] =>
  chunk('VP8L', [0x2f, ...le((w - 1) + (h - 1) * 2 ** 14, 4), 0, 0, 0, 0])
const vp8xChunk = (w: number, h: number, flags: number): number[] =>
  chunk('VP8X', [flags, 0, 0, 0, ...le(w - 1, 3), ...le(h - 1, 3)])

export const webpVp8 = (w = 30, h = 20): Uint8Array => riffWebp(vp8Chunk(w, h))
export const webpVp8l = (w = 31, h = 21): Uint8Array => riffWebp(vp8lChunk(w, h))
/** VP8X canvas with a lossy still image inside. */
export const webpVp8x = (w = 40, h = 30): Uint8Array => riffWebp(vp8xChunk(w, h, 0), vp8Chunk(w, h))
/** VP8X with the animation flag, an ANIM chunk and one ANMF frame. */
export const webpVp8xAnimated = (w = 40, h = 30): Uint8Array =>
  riffWebp(
    vp8xChunk(w, h, 0x02),
    chunk('ANIM', [0, 0, 0, 0, 0, 0]),
    chunk('ANMF', [...le(0, 3), ...le(0, 3), ...le(w - 1, 3), ...le(h - 1, 3), ...le(100, 3), 0, ...vp8Chunk(w, h)]),
  )
/** Ten bytes: "RIFF", a size, "WEBP" and nothing else. */
export const riffWebpTen = (): Uint8Array => join(text('RIFF'), le(2, 4), text('WEBP'))
/** A RIFF/WEBP prefix followed by HTML instead of a chunk. */
export const riffHtml = (): Uint8Array => join(text('RIFF'), le(40, 4), text('WEBP'), text('<html><script>alert(1)</script>'))

const gifHeader = (w: number, h: number): number[] => [...text('GIF89a'), ...le(w, 2), ...le(h, 2), 0x80, 0, 0, 0, 0, 0, 255, 255, 255]
const gce = [0x21, 0xf9, 0x04, 0x00, 0x0a, 0x00, 0x00, 0x00]
const frame = [0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0x02, 0x02, 0x44, 0x01, 0x00] // a 1 x 1 image, valid LZW data
const netscape = [0x21, 0xff, 0x0b, ...text('NETSCAPE2.0'), 0x03, 0x01, 0x00, 0x00, 0x00]
/** Two frames and the looping extension; the logical screen is w x h, the frames are 1 x 1. */
export const gifAnimated = (w = 40, h = 30): Uint8Array => join(gifHeader(w, h), netscape, gce, frame, gce, frame, [0x3b])
/** Two frames without the looping extension: only the second image descriptor says it is animated. */
export const gifTwoFramesNoLoop = (w = 40, h = 30): Uint8Array => join(gifHeader(w, h), gce, frame, gce, frame, [0x3b])
/** A GIF header and screen descriptor on JPEG bytes (a polyglot): no GIF block follows. */
export const gifOnJpeg = (): Uint8Array => join(text('GIF89a'), le(40, 2), le(30, 2), [0, 0, 0], [...jpeg(50, 40)])
/** A GIF with a 256-entry global color table: the first block lies at byte 781, past a 64-byte head. */
export const gifBigTable = (w = 40, h = 30): Uint8Array =>
  join([...text('GIF89a'), ...le(w, 2), ...le(h, 2), 0xf7, 0, 0], new Array<number>(768).fill(7), netscape, gce, frame, gce, frame, [0x3b])
export const gifSingle = (w = 40, h = 30): Uint8Array => join(gifHeader(w, h), gce, frame, [0x3b])

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = (bytes: number[]): number => {
  let c = 0xffffffff
  for (const b of bytes) c = (crcTable[(c ^ b) & 0xff] as number) ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
const pngChunk = (type: string, data: number[]): number[] => [...be(data.length, 4), ...text(type), ...data, ...be(crc32([...text(type), ...data]), 4)]
/** Signature and a valid IHDR; the IDAT holds a stub, not a decodable image. */
export const png = (w = 64, h = 48): Uint8Array =>
  join(
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    pngChunk('IHDR', [...be(w, 4), ...be(h, 4), 8, 6, 0, 0, 0]),
    pngChunk('IDAT', [0x78, 0x9c, 0x03, 0x00, 0x00, 0x00, 0x00, 0x01]),
    pngChunk('IEND', []),
  )
/** The same PNG with an acTL (animation control) chunk after IHDR: an APNG. */
export const apng = (w = 64, h = 48): Uint8Array =>
  join(
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    pngChunk('IHDR', [...be(w, 4), ...be(h, 4), 8, 6, 0, 0, 0]),
    pngChunk('acTL', [...be(2, 4), ...be(0, 4)]),
    pngChunk('IEND', []),
  )

/** SOI, a JFIF APP0 segment, a baseline start-of-frame (h x w), EOI. */
export const jpeg = (w = 50, h = 40): Uint8Array =>
  join(
    [0xff, 0xd8],
    [0xff, 0xe0, 0x00, 0x10, ...text('JFIF'), 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00],
    [0xff, 0xc0, 0x00, 0x0b, 0x08, ...be(h, 2), ...be(w, 2), 0x01, 0x01, 0x11, 0x00],
    [0xff, 0xd9],
  )
/** SOI and an APP1 (EXIF) segment longer than the head, so the start-of-frame lies beyond 64 bytes. */
export const jpegLongExif = (): Uint8Array =>
  join([0xff, 0xd8], [0xff, 0xe1, 0x01, 0x00, ...text('Exif'), 0, 0], new Array<number>(248).fill(0) /* APP1 length 0x0100 = 2 + 'Exif\0\0' 6 + 248 */, [...jpeg(50, 40).slice(2)])

export const svg = (): Uint8Array => join(text('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><script>alert(1)</script></svg>'))
export const html = (): Uint8Array => join(text('<!doctype html><html><body><script>alert(1)</script></body></html>'))

/** File name -> bytes, for `scripts/write-media-fixtures.ts` and its test. */
export const FIXTURES: Record<string, Uint8Array> = {
  'webp-vp8.webp': webpVp8(),
  'webp-vp8l.webp': webpVp8l(),
  'webp-vp8x.webp': webpVp8x(),
  'webp-vp8x-animated.webp': webpVp8xAnimated(),
  'riff-webp-10-bytes.webp': riffWebpTen(),
  'riff-html.webp': riffHtml(),
  'animated.gif': gifAnimated(),
  'two-frames-no-loop.gif': gifTwoFramesNoLoop(),
  'single-frame.gif': gifSingle(),
  'gif-header-on-jpeg.gif': gifOnJpeg(),
  'big-color-table.gif': gifBigTable(),
  'image.png': png(),
  'animated.png': apng(),
  'image.jpg': jpeg(),
  'long-exif.jpg': jpegLongExif(),
  'image.svg': svg(),
  'page.html': html(),
}
