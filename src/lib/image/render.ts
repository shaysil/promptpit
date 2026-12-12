// Decode, scale and WebP-encode one still image (IM-spec §1). It runs in the worker (process.worker.ts) when the browser
// has `OffscreenCanvas`, and on the main thread otherwise. Browser APIs only: `createImageBitmap`, a canvas, and
// `toBlob`/`convertToBlob` with `image/webp`.
import { MEDIA_LIMITS, type MediaKind } from '@shared/rules/media.ts'
import { centerCrop, clampCrop } from './crop.ts'
import { ImageError, type CropBox } from './types.ts'

/** First try and the one retry (IM-spec §1: "about 0.82", then once lower). */
export const WEBP_QUALITIES = [0.82, 0.6] as const

export type RenderJob = { file: Blob; kind: MediaKind; crop?: CropBox }
export type Rendered = { blob: Blob; width: number; height: number }

/** Longest side at most `max`, never upscaled; both sides stay at least 1 px. */
export function fitWithin(width: number, height: number, max: number): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

/**
 * Encodes at each quality in turn and returns the first blob within the WebP limit. A blob that is not WebP (a browser
 * that cannot encode it falls back to PNG) is `unsupported`; still over the limit after the retry is `too_large_output`.
 */
export async function encodeUnderLimit(
  encode: (quality: number) => Promise<Blob | null>,
  maxBytes: number = MEDIA_LIMITS.webpMaxBytes,
): Promise<Blob> {
  for (const quality of WEBP_QUALITIES) {
    const blob = await encode(quality)
    if (!blob || blob.type !== 'image/webp') throw new ImageError('unsupported')
    if (blob.size <= maxBytes) return blob
  }
  throw new ImageError('too_large_output')
}

type Surface = { canvas: OffscreenCanvas | HTMLCanvasElement; encode: (quality: number) => Promise<Blob | null> }

function makeSurface(width: number, height: number): Surface {
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(width, height)
    return { canvas, encode: (quality) => canvas.convertToBlob({ type: 'image/webp', quality }) }
  }
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return { canvas, encode: (quality) => new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', quality)) }
}

export async function render({ file, kind, crop }: RenderJob): Promise<Rendered> {
  let bitmap: ImageBitmap
  try {
    // The EXIF orientation is applied while decoding, and the canvas below carries no metadata, so the WebP is upright
    // and holds no EXIF, GPS or XMP chunk.
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    throw new ImageError('unsupported')
  }
  try {
    const source =
      kind === 'avatar'
        ? crop
          ? clampCrop(crop, bitmap.width, bitmap.height, 1)
          : centerCrop(bitmap.width, bitmap.height)
        : { x: 0, y: 0, size: 0 }
    const out =
      kind === 'avatar'
        ? { width: MEDIA_LIMITS.avatarSide, height: MEDIA_LIMITS.avatarSide }
        : fitWithin(bitmap.width, bitmap.height, MEDIA_LIMITS.maxSide)
    const surface = makeSurface(out.width, out.height)
    const context = surface.canvas.getContext('2d') as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null
    if (!context) throw new ImageError('unsupported')
    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = 'high'
    if (kind === 'avatar') {
      context.drawImage(bitmap, source.x, source.y, source.size, source.size, 0, 0, out.width, out.height)
    } else {
      context.drawImage(bitmap, 0, 0, bitmap.width, bitmap.height, 0, 0, out.width, out.height)
    }
    const blob = await encodeUnderLimit(surface.encode)
    return { blob, width: out.width, height: out.height }
  } finally {
    bitmap.close()
  }
}
