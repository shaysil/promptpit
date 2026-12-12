// Frame counting of a GIF, over the whole file. `sniffImage` (shared/rules/media.ts) only reads 64 bytes, so its
// `animated` flag is a guess; this is the real answer, used to decide whether a GIF is kept as it is (animated) or
// re-encoded as a still image (one frame). It walks the GIF blocks and never decodes pixels, so it is cheap and does
// not depend on `ImageDecoder` (missing in Safari and Firefox).

/** Index just after the data sub-blocks that start at `start` (each is a length byte and data; a zero length ends them). */
function skipSubBlocks(bytes: Uint8Array, start: number): number {
  let at = start
  while (at < bytes.length && bytes[at]! > 0) at += bytes[at]! + 1
  return at + 1
}

/**
 * The number of image descriptors (frames) before the trailer. A truncated file gives the frames seen so far, and a
 * block that is not a GIF block ends the walk. Stops counting at `limit` (default 2): the pipeline only needs to know
 * one frame or more.
 */
export function countGifFrames(bytes: Uint8Array, limit = 2): number {
  if (bytes.length < 13) return 0
  const packed = bytes[10]!
  let at = 13 + (packed & 0x80 ? 3 * 2 ** ((packed & 0x07) + 1) : 0)
  let frames = 0
  while (at < bytes.length && frames < limit) {
    const block = bytes[at]
    if (block === 0x21) {
      at = skipSubBlocks(bytes, at + 2) // extension: introducer, label, sub-blocks
    } else if (block === 0x2c) {
      frames += 1
      const local = bytes[at + 9] ?? 0
      // Image descriptor (10 bytes), optional local color table, LZW code size byte, then the data sub-blocks.
      at = skipSubBlocks(bytes, at + 10 + (local & 0x80 ? 3 * 2 ** ((local & 0x07) + 1) : 0) + 1)
    } else break // trailer (0x3b) or not a GIF block
  }
  return frames
}
