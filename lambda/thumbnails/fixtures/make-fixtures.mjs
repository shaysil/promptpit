// Makes the small test images in this folder with the Lambda's own sharp. Run: node lambda/thumbnails/fixtures/make-fixtures.mjs
// (after `npm run lambda:install`). The output is committed so the tests never depend on how it was made; this script
// only records how. Every image is a synthetic gradient with a few bars: no photo, no face, no metadata.
import { writeFile } from 'node:fs/promises'
import sharp from 'sharp'

const here = new URL('./', import.meta.url)

/** A raw RGB gradient with three bars, so a resize visibly changes pixels. `shift` moves the hue (animation frames). */
function gradient(width, height, shift = 0) {
  const buf = Buffer.alloc(width * height * 3)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3
      const bar = Math.floor((x / width) * 3) === 1 && y > height / 3 && y < (2 * height) / 3
      buf[i] = bar ? 250 : (Math.floor((x / width) * 255) + shift) % 256
      buf[i + 1] = bar ? 250 : Math.floor((y / height) * 255)
      buf[i + 2] = bar ? 250 : (128 + shift) % 256
    }
  }
  return buf
}
const raw = (width, height, shift) => sharp(gradient(width, height, shift), { raw: { width, height, channels: 3 } })

// 1600x900: the largest stored image (MEDIA_LIMITS.maxSide), a WebP like the one the client makes.
await writeFile(new URL('large-1600x900.webp', here), await raw(1600, 900).webp({ quality: 40 }).toBuffer())
// 300x200: already smaller than a thumbnail, must not be upscaled.
await writeFile(new URL('small-300x200.webp', here), await raw(300, 200).webp({ quality: 60 }).toBuffer())
// 600x400 animated GIF, three frames of different hue, 100 ms each, looping.
const frames = 3
const pages = Buffer.concat([0, 80, 160].map((shift) => gradient(600, 400, shift)))
await writeFile(
  new URL('animated-600x400.gif', here),
  await sharp(pages, { raw: { width: 600, height: 400 * frames, channels: 3, pageHeight: 400 } })
    .gif({ loop: 0, delay: [100, 100, 100], colours: 8, dither: 0 })
    .toBuffer(),
)
