// Media rules for images (IM-spec §1, §3, "Upload, check and read"): limits, magic-byte sniffing of the first
// bytes of an object, upload checks, the image grid layout and the S3 keys. Pure code, no Node APIs: the server
// (api/) and the browser (src/) both import it. The app server never decodes images (IM-spec constraints); it
// only reads `MEDIA_LIMITS.headBytes` bytes and asks `sniffImage` what they are.

/** One megabyte, in bytes. Used everywhere, display included (IM ruling 7). */
export const MB = 1_048_576

export const MEDIA_LIMITS = {
  /** Longest side of a post image, in px. Never upscaled. */
  maxSide: 1600,
  /** Largest stored WebP (post image or avatar), in bytes. */
  webpMaxBytes: 1.5 * MB,
  /** Largest stored animated GIF, in bytes. */
  gifMaxBytes: 2 * MB,
  /** Largest file the picker accepts before processing, in bytes. */
  inputMaxBytes: 15 * MB,
  /** Avatars are exactly this wide and this high, in px. */
  avatarSide: 256,
  /** Stored bytes per person (posts and avatar). */
  personQuota: 40 * MB,
  /** Stored bytes for the whole cohort (free-tier rule). */
  totalCap: 4096 * MB,
  /** Uploads for the whole cohort in one UTC calendar month (free-tier rule). */
  monthlyUploads: 400,
  /** Images on one post. */
  maxImages: 4,
  /** Longest image description (alt text), in characters. */
  altMax: 500,
  /** Seconds a presigned upload stays valid. */
  uploadTtlSec: 600,
  /** Bytes read from the start of an uploaded object for `sniffImage`. */
  headBytes: 64,
} as const

/**
 * The most the shared storage may hold when image bytes live in the database (`BLOB_STORE=db`, IM.24): Neon's free plan has
 * 0.5 GB for everything, so uploads pause well before it fills. S3 uses `MEDIA_LIMITS.totalCap`.
 */
export const DB_STORE_TOTAL_CAP = 350 * MB

/**
 * The largest request body of an upload to this server (`BLOB_STORE=db`): the largest stored image plus room for the form
 * fields and the multipart framing. The server and the upload route both cap the body with it.
 */
export const MEDIA_UPLOAD_BODY_LIMIT = Math.max(MEDIA_LIMITS.webpMaxBytes, MEDIA_LIMITS.gifMaxBytes) + 64 * 1024

/** The only types that are stored. */
export type MediaMime = 'image/webp' | 'image/gif'
export type MediaKind = 'post' | 'avatar' | 'message'

export type SniffedImage = {
  format: 'webp' | 'gif' | 'png' | 'jpeg'
  width: number
  height: number
  /**
   * WebP and PNG: read from the header. GIF: a best-effort guess from the 64-byte head; `false` is not proof of one
   * frame, so callers must not refuse a GIF because of it.
   */
  animated: boolean
}

/** Cache-Control of every stored object: a media id never changes content. */
export const MEDIA_CACHE_CONTROL = 'private, max-age=31536000, immutable'

/** Bucket key of the uploaded WebP or GIF. */
export const mediaKey = (id: string): string => `media/${id}`
/**
 * Bucket key the browser POSTs to (the staging key). `complete` checks the object here and then copies it to `media/<id>`
 * only if it is still the object it checked, so a reused presigned POST can never change what `media/<id>` holds.
 * Never served; the bucket expires it after a day.
 */
export const uploadKey = (id: string): string => `uploads/${id}`
/** Bucket key of the thumbnail the Lambda makes. */
export const thumbKey = (id: string): string => `thumbs/${id}.webp`

// ---- sniffing -------------------------------------------------------------------------------------------------

const ascii = (head: Uint8Array, at: number, text: string): boolean => {
  if (at < 0 || at + text.length > head.length) return false
  for (let i = 0; i < text.length; i++) if (head[at + i] !== text.charCodeAt(i)) return false
  return true
}
const u8 = (head: Uint8Array, at: number): number => head[at] ?? -1
const u16le = (head: Uint8Array, at: number): number => (head[at] ?? 0) | ((head[at + 1] ?? 0) << 8)
const u16be = (head: Uint8Array, at: number): number => ((head[at] ?? 0) << 8) | (head[at + 1] ?? 0)
const u24le = (head: Uint8Array, at: number): number => u16le(head, at) | ((head[at + 2] ?? 0) << 16)
const u32le = (head: Uint8Array, at: number): number => (u24le(head, at) | ((head[at + 3] ?? 0) << 24)) >>> 0
const u32be = (head: Uint8Array, at: number): number => ((u16be(head, at) << 16) | u16be(head, at + 2)) >>> 0

const found = (
  format: SniffedImage['format'],
  width: number,
  height: number,
  animated: boolean,
): SniffedImage | null => (width >= 1 && height >= 1 ? { format, width, height, animated } : null)

/** "RIFF" size "WEBP", then the first chunk: lossy VP8, lossless VP8L or extended VP8X (which says if it is animated). */
function sniffWebp(head: Uint8Array): SniffedImage | null {
  if (!ascii(head, 0, 'RIFF') || !ascii(head, 8, 'WEBP')) return null
  if (ascii(head, 12, 'VP8 ')) {
    // Chunk data at 20: 3-byte frame tag, start code 9d 01 2a, then two 14-bit sizes (the top 2 bits are the scale).
    if (head.length < 30) return null
    if (u8(head, 23) !== 0x9d || u8(head, 24) !== 0x01 || u8(head, 25) !== 0x2a) return null
    return found('webp', u16le(head, 26) & 0x3fff, u16le(head, 28) & 0x3fff, false)
  }
  if (ascii(head, 12, 'VP8L')) {
    // Chunk data at 20: signature 0x2f, then 14 bits of width-1 and 14 bits of height-1.
    if (head.length < 25 || u8(head, 20) !== 0x2f) return null
    const bits = u32le(head, 21)
    return found('webp', (bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1, false)
  }
  if (ascii(head, 12, 'VP8X')) {
    // Chunk data at 20: flags (bit 1 = animation), 3 reserved bytes, then 24-bit canvas width-1 and height-1.
    if (head.length < 30) return null
    return found('webp', u24le(head, 24) + 1, u24le(head, 27) + 1, (u8(head, 20) & 0x02) !== 0)
  }
  return null
}

/** Index just after the data sub-blocks that start at `at` (each is a length byte and data; a zero length ends them). */
function skipSubBlocks(head: Uint8Array, start: number): number {
  let at = start
  while (at < head.length && u8(head, at) > 0) at += u8(head, at) + 1
  return at + 1
}

/**
 * GIF logical screen (width, height), accepted only when the head holds the 13-byte header and the first block
 * after the global color table is a real GIF block (extension 0x21 or image descriptor 0x2c). That refuses a GIF
 * header put on other bytes (a polyglot). A global color table big enough to push the first block past the head
 * cannot be checked, and is accepted.
 *
 * `animated` is a best-effort guess from what the head holds (a looping application extension, NETSCAPE2.0 or
 * ANIMEXTS1.0, or a second image descriptor). `false` is not proof of one frame.
 */
function sniffGif(head: Uint8Array): SniffedImage | null {
  if (!ascii(head, 0, 'GIF87a') && !ascii(head, 0, 'GIF89a')) return null
  const width = u16le(head, 6)
  const height = u16le(head, 8)
  const packed = u8(head, 10)
  if (head.length < 13 || packed < 0) return null
  let at = 13 + (packed & 0x80 ? 3 * 2 ** ((packed & 0x07) + 1) : 0)
  let frames = 0
  let animated = false
  while (at < head.length && !animated) {
    const block = u8(head, at)
    if (block === 0x21) {
      // Extension: introducer, label, then data sub-blocks. A looping application extension marks an animation.
      if (u8(head, at + 1) === 0xff && (ascii(head, at + 3, 'NETSCAPE2.0') || ascii(head, at + 3, 'ANIMEXTS1.0'))) animated = true
      at = skipSubBlocks(head, at + 2)
    } else if (block === 0x2c) {
      // Image descriptor (10 bytes, optional local color table), LZW code size, then data sub-blocks.
      frames += 1
      animated = frames >= 2
      const local = u8(head, at + 9)
      at = skipSubBlocks(head, at + 10 + (local > 0 && local & 0x80 ? 3 * 2 ** ((local & 0x07) + 1) : 0) + 1)
    } else if (block === 0x3b && frames > 0) break // trailer after a frame
    else return null // trailer before any frame, or not a GIF block
  }
  return found('gif', width, height, animated)
}

/** 8-byte signature, then IHDR (width and height, big-endian). An `acTL` chunk right after it marks APNG. */
function sniffPng(head: Uint8Array): SniffedImage | null {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  if (head.length < 24 || signature.some((b, i) => head[i] !== b) || !ascii(head, 12, 'IHDR')) return null
  return found('png', u32be(head, 16), u32be(head, 20), ascii(head, 37, 'acTL'))
}

/** FF D8 FF, then marker segments up to the first start-of-frame. A head that ends first gives 0 x 0. */
function sniffJpeg(head: Uint8Array): SniffedImage | null {
  if (u8(head, 0) !== 0xff || u8(head, 1) !== 0xd8 || u8(head, 2) !== 0xff) return null
  let at = 2
  while (at + 3 < head.length && u8(head, at) === 0xff) {
    const marker = u8(head, at + 1)
    if (marker === 0xff) {
      at += 1 // fill byte
      continue
    }
    const isFrame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc
    if (isFrame) {
      if (at + 9 > head.length) break // the frame header is cut off by the end of the head
      return found('jpeg', u16be(head, at + 7), u16be(head, at + 5), false)
    }
    at += 2 + u16be(head, at + 2)
  }
  return { format: 'jpeg', width: 0, height: 0, animated: false }
}

/**
 * What the first bytes of an object are, by magic bytes only (never by the declared type or a file name).
 * `animated` is only a guess for a GIF (see `SniffedImage.animated`).
 * `null` for anything that is not WebP, GIF, PNG or JPEG, and for a header that is too short or has a zero size.
 * JPEG dimensions are 0 when the start-of-frame marker lies beyond the head: only WebP and GIF are stored, so a
 * JPEG is only ever refused.
 */
export function sniffImage(head: Uint8Array): SniffedImage | null {
  return sniffWebp(head) ?? sniffGif(head) ?? sniffPng(head) ?? sniffJpeg(head)
}

// ---- limits ---------------------------------------------------------------------------------------------------

const isMime = (mime: string): mime is MediaMime => mime === 'image/webp' || mime === 'image/gif'

/**
 * The most bytes an upload of this kind and type may have. An avatar is a WebP only, so an avatar GIF has no
 * room (0). A chat message image follows the post limits.
 */
export function limitFor(kind: MediaKind, mime: MediaMime): number {
  if (mime === 'image/gif') return kind === 'avatar' ? 0 : MEDIA_LIMITS.gifMaxBytes
  return MEDIA_LIMITS.webpMaxBytes
}

const isSize = (n: number): boolean => Number.isSafeInteger(n) && n >= 1

/**
 * The declared-limits check of `POST /api/data/media/uploads` (IM-spec "Upload, check and read" step 1), run again
 * on the real values at `complete` (step 3). Order: type, dimensions, size. `null` means allowed. A size that is
 * not a whole number of at least 1 byte is `bad_type` (nothing usable was sent).
 */
export function checkUpload(u: {
  kind: MediaKind
  mime: string
  bytes: number
  width: number
  height: number
}): 'too_large' | 'bad_dimensions' | 'bad_type' | null {
  if (!isMime(u.mime) || (u.kind === 'avatar' && u.mime !== 'image/webp') || !isSize(u.bytes)) return 'bad_type'
  const sideOk =
    u.kind === 'avatar'
      ? u.width === MEDIA_LIMITS.avatarSide && u.height === MEDIA_LIMITS.avatarSide
      : // The IM-spec names no size for a GIF, so it gets the post limit too: without one, a 65535 x 65535 GIF of a few
        // hundred bytes would pass and cost every viewer's browser gigabytes to decode.
        isSize(u.width) && isSize(u.height) && u.width <= MEDIA_LIMITS.maxSide && u.height <= MEDIA_LIMITS.maxSide
  if (!sideOk) return 'bad_dimensions'
  return u.bytes > limitFor(u.kind, u.mime) ? 'too_large' : null
}

// ---- grid -----------------------------------------------------------------------------------------------------

export type GridLayout = 'single' | 'pair' | 'one-two' | 'quad'

/** Image grid of a post (IM-spec §1): 1 keeps its ratio, 2 side by side, 3 one large and two stacked, 4 is 2 x 2. */
export function gridLayout(n: number): GridLayout {
  if (n >= 4) return 'quad'
  if (n === 3) return 'one-two'
  if (n === 2) return 'pair'
  return 'single'
}

const MIN_ASPECT = 4 / 5
const MAX_ASPECT = 16 / 9

/** Width over height of a single image's box: its own ratio, clamped between 4:5 (tall) and 16:9 (wide). */
export function singleAspect(width: number, height: number): number {
  if (!(width > 0) || !(height > 0)) return 1
  return Math.min(MAX_ASPECT, Math.max(MIN_ASPECT, width / height))
}

/** Values of the "Image 2 of 3, by Omar Haddad" fallback alt text; the caller formats it with i18n. `index` is 1-based. */
export function altFallback(
  index: number,
  total: number,
  authorName: string,
): { key: 'media.altFallback'; index: number; total: number; name: string } {
  return { key: 'media.altFallback', index, total, name: authorName }
}
