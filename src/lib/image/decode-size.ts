// When can a big PNG or WebP be decoded straight at its target size (`createImageBitmap` `resizeWidth`/`resizeHeight`)?
// Only when the header size is the upright size, so no EXIF rotation can turn it: a JPEG may carry an orientation
// (and its dimensions are not always in the head), so it is always decoded at full size and drawn down.
import { MEDIA_LIMITS, type MediaKind, type SniffedImage } from '@shared/rules/media.ts'
import { fitWithin } from './render.ts'

/** How many bytes from the start of the file `decodeSizeFor` needs: enough to walk the PNG chunks before the first IDAT. */
export const DECODE_SIZE_HEAD_BYTES = 65_536

const ascii = (bytes: Uint8Array, at: number, text: string): boolean => {
  for (let i = 0; i < text.length; i++) if (bytes[at + i] !== text.charCodeAt(i)) return false
  return true
}

/** True when a PNG has an `eXIf` chunk before its first `IDAT`, or when the chunks cannot be followed that far in `bytes`. */
export function pngMayRotate(bytes: Uint8Array): boolean {
  let at = 8
  while (at + 8 <= bytes.length) {
    const length = (((bytes[at]! << 24) | (bytes[at + 1]! << 16) | (bytes[at + 2]! << 8) | bytes[at + 3]!) >>> 0)
    if (ascii(bytes, at + 4, 'eXIf')) return true
    if (ascii(bytes, at + 4, 'IDAT')) return false
    at += 12 + length
  }
  return true
}

/**
 * The size to decode a post image at, or `undefined` to decode at full size and scale on the canvas. Set only for a
 * still PNG or WebP that is bigger than the 1600 px limit and has no EXIF (so the header size is the upright size).
 */
export function decodeSizeFor(
  sniffed: SniffedImage,
  kind: MediaKind,
  bytes: Uint8Array,
): { width: number; height: number } | undefined {
  if (kind === 'avatar' || sniffed.animated) return undefined
  if (Math.max(sniffed.width, sniffed.height) <= MEDIA_LIMITS.maxSide) return undefined
  if (sniffed.format === 'png') return pngMayRotate(bytes) ? undefined : fitWithin(sniffed.width, sniffed.height, MEDIA_LIMITS.maxSide)
  if (sniffed.format === 'webp') {
    const extended = ascii(bytes, 12, 'VP8X')
    if (extended && (bytes[20]! & 0x08) !== 0) return undefined // the EXIF flag of VP8X
    return fitWithin(sniffed.width, sniffed.height, MEDIA_LIMITS.maxSide)
  }
  return undefined
}
