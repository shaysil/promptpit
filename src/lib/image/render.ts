// Decode, scale and WebP-encode one still image (IM-spec §1). It runs in the worker (process.worker.ts) when the browser
// has `OffscreenCanvas`, and on the main thread otherwise. Browser APIs only: `createImageBitmap`, a canvas, and
// `toBlob`/`convertToBlob` with `image/webp`.
import { MEDIA_LIMITS, type MediaKind } from '@shared/rules/media.ts'
import { centerCrop, clampCrop } from './crop.ts'
import { ImageError, type CropBox } from './types.ts'

/** First try and the one retry (IM-spec §1: "about 0.82", then once lower). */
export const WEBP_QUALITIES = [0.82, 0.6] as const

/** `resizeTo`: decode a post image straight at this size (decode-size.ts); `crop` is for an avatar. */
export type RenderJob = { file: Blob; kind: MediaKind; crop?: CropBox; resizeTo?: { width: number; height: number } }
export type Rendered = { blob: Blob; width: number; height: number }

/** Longest side at most `max`, never upscaled; both sides stay at least 1 px. */
export function fitWithin(width: number, height: number, max: number): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

/**
 * Encodes at each quality in turn and returns the first blob within the WebP limit. `null` or a blob that is not WebP
 * (a browser that cannot encode it falls back to PNG) is `no_webp_encoder`; still over the limit after the retry is
 * `too_large_output`. A rejected `encode` becomes `encode_failed`.
 */
export async function encodeUnderLimit(
  encode: (quality: number) => Promise<Blob | null>,
  maxBytes: number = MEDIA_LIMITS.webpMaxBytes,
): Promise<Blob> {
  for (const quality of WEBP_QUALITIES) {
    let blob: Blob | null
    try {
      blob = await encode(quality)
    } catch {
      throw new ImageError('encode_failed')
    }
    if (!blob || blob.type !== 'image/webp') throw new ImageError('no_webp_encoder')
    if (blob.size <= maxBytes) return blob
  }
  throw new ImageError('too_large_output')
}

let webpProbe: Promise<boolean> | null = null

/**
 * Whether this browser can encode WebP from a canvas (older Safari answers PNG instead). Probed once with a 1 x 1
 * canvas and cached, so the answer is known before a photo is read or decoded. Never rejects.
 */
export function canEncodeWebp(): Promise<boolean> {
  webpProbe ??= (async () => {
    try {
      if (typeof OffscreenCanvas !== 'undefined') {
        const canvas = new OffscreenCanvas(1, 1)
        canvas.getContext('2d')
        return (await canvas.convertToBlob({ type: 'image/webp' })).type === 'image/webp'
      }
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 1
      return canvas.toDataURL('image/webp').startsWith('data:image/webp')
    } catch {
      return false
    }
  })()
  return webpProbe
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

/** Decodes with the EXIF orientation applied. An engine that rejects the options (TypeError) gets one plain retry. */
async function decode(file: Blob, resizeTo?: { width: number; height: number }): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file, {
      imageOrientation: 'from-image',
      ...(resizeTo ? { resizeWidth: resizeTo.width, resizeHeight: resizeTo.height, resizeQuality: 'high' as const } : {}),
    })
  } catch (error) {
    if (!(error instanceof TypeError)) throw error
    return createImageBitmap(file)
  }
}

/** Never rejects with anything but an `ImageError`: a failed draw or encode is `encode_failed`. */
export async function render({ file, kind, crop, resizeTo }: RenderJob): Promise<Rendered> {
  let bitmap: ImageBitmap
  try {
    // The EXIF orientation is applied while decoding, and the canvas below carries no metadata, so the WebP is upright
    // and holds no EXIF, GPS or XMP chunk.
    bitmap = await decode(file, kind !== 'avatar' ? resizeTo : undefined)
  } catch {
    throw new ImageError('unsupported')
  }
  let surface: Surface | null = null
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
    surface = makeSurface(out.width, out.height)
    const context = surface.canvas.getContext('2d') as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null
    if (!context) throw new ImageError('encode_failed')
    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = 'high'
    if (kind === 'avatar') {
      context.drawImage(bitmap, source.x, source.y, source.size, source.size, 0, 0, out.width, out.height)
    } else {
      context.drawImage(bitmap, 0, 0, bitmap.width, bitmap.height, 0, 0, out.width, out.height)
    }
    const blob = await encodeUnderLimit(surface.encode)
    return { blob, width: out.width, height: out.height }
  } catch (error) {
    throw error instanceof ImageError ? error : new ImageError('encode_failed')
  } finally {
    bitmap.close()
    // Give the pixel memory back now: a phone may hold several of these in a row.
    if (surface) surface.canvas.width = surface.canvas.height = 0
  }
}
