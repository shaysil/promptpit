// The pure part of the thumbnail Lambda (IM-spec, Thumbnail Lambda): bytes in, a 480 px wide WebP out.
// sharp is loaded on first use, so a missing install gives one clear error instead of a failed import.

export const THUMB_WIDTH = 480
/** sharp's WebP quality, 0 to 100 (0.8 in the spec). */
export const THUMB_QUALITY = 80
/** The only types the app stores (shared/rules/media.ts `MediaMime`); this Lambda imports nothing from the app. */
const MIMES = new Set(['image/webp', 'image/gif'])
/**
 * A GIF has no size limit except its 2 MB of bytes, and a flat 2 MB GIF can hold a huge canvas. sharp decodes to
 * 4 bytes a pixel, and the Lambda has 512 MB, so refuse past this many pixels instead of running out of memory.
 */
const MAX_INPUT_PIXELS = 40_000_000

/**
 * @param {() => Promise<{ default: unknown }>} [importSharp] replaced in tests
 * @returns {Promise<typeof import('sharp')>}
 */
export async function loadSharp(importSharp = () => import('sharp')) {
  try {
    return /** @type {any} */ ((await importSharp()).default)
  } catch (error) {
    const code = /** @type {{ code?: string }} */ (error)?.code
    if (code === 'ERR_MODULE_NOT_FOUND' || code === 'MODULE_NOT_FOUND') {
      throw new Error('sharp is not installed: run npm run lambda:install (npm ci --ignore-scripts in lambda/thumbnails)', { cause: error })
    }
    throw error
  }
}

/**
 * @param {Uint8Array} buf the stored WebP or GIF
 * @param {string} mime its Content-Type
 * @returns {Promise<{ body: Buffer, width: number, height: number }>}
 */
export async function makeThumbnail(buf, mime) {
  if (!MIMES.has(mime)) throw new Error(`unsupported image type "${mime}"`)
  const sharp = await loadSharp()
  // `animated: false` (also sharp's default) reads one frame, so a GIF or animated WebP gives its first frame.
  // sharp writes no EXIF or ICC unless asked; `rotate()` first applies an orientation tag the input may carry.
  const { data, info } = await sharp(Buffer.from(buf), { animated: false, limitInputPixels: MAX_INPUT_PIXELS })
    .rotate()
    .resize({ width: THUMB_WIDTH, withoutEnlargement: true })
    .webp({ quality: THUMB_QUALITY })
    .toBuffer({ resolveWithObject: true })
  return { body: data, width: info.width, height: info.height }
}
