// Makes the seed images in api/_db/seed/media/ with the Lambda's own sharp (PLAN IM.21, IM-spec Seed).
// Run: node lambda/thumbnails/scripts/make-seed-media.mjs   (after `npm run lambda:install`)
// The output is committed, so the seed and its tests never depend on how it was made; this script records how.
// Every image is flat art drawn from rectangles, circles and polygons: no photo, no face, no gradient, no text, no
// metadata. Together the files stay well under 400 KB (the seed test checks it). Thumbnails come from the Lambda's own
// `makeThumbnail`, so the seed has exactly what the Lambda would write; avatars are already smaller than a thumbnail,
// so their thumbnail is the same size.
//
// Re-running changes nothing unless this file changes (sharp's output is deterministic for the same input).
import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import sharp from 'sharp'
import { makeThumbnail } from '../thumbnail.mjs'

const out = new URL('../../../api/_db/seed/media/', import.meta.url)

// A small flat palette. `ink` is the dark text colour of the mock screens, the rest are surfaces and accents.
const C = {
  paper: '#f6f4ff',
  white: '#ffffff',
  ink: '#241f3a',
  inkSoft: '#5b5675',
  line: '#d9d4ee',
  violet: '#6d4aff',
  violetSoft: '#e3dcff',
  butter: '#ffe9a8',
  sky: '#bfe3ff',
  mint: '#bff0d8',
  blush: '#ffd0dc',
  coral: '#ff7a6b',
  green: '#27a36b',
  navy: '#1e2a52',
  dusk: '#3b2a63',
  night: '#101a3a',
}

const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`
const rect = (x, y, w, h, fill, r = 0) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`
const circle = (cx, cy, r, fill) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}"/>`
const poly = (points, fill) => `<polygon points="${points}" fill="${fill}"/>`
/** Bars that read as lines of text on a mock screen. `widths` are fractions of `w`. */
const textLines = (x, y, w, widths, fill, gap = 26, h = 10) => widths.map((f, i) => rect(x, y + i * gap, Math.round(w * f), h, fill, h / 2)).join('')
const windowChrome = (w, h) =>
  rect(0, 0, w, h, C.paper) + rect(0, 0, w, 56, C.white) + circle(34, 28, 8, C.coral) + circle(60, 28, 8, C.butter) + circle(86, 28, 8, C.green) + rect(0, 56, w, 2, C.line)

// 1 and 2: output screenshots of a prompt, 1280x800.
const outputTable = () =>
  svg(
    1280,
    800,
    windowChrome(1280, 800) +
      rect(80, 110, 1120, 60, C.violetSoft, 12) +
      textLines(110, 134, 700, [0.55], C.violet, 0, 12) +
      // a table: header row, then four rows with a bold changed cell
      rect(80, 220, 1120, 56, C.ink, 12) +
      [0, 1, 2, 3].map((r) => rect(80, 296 + r * 84, 1120, 72, r % 2 ? C.white : C.violetSoft, 12)).join('') +
      [0, 1, 2, 3].map((r) => rect(110, 322 + r * 84, 180 + ((r * 53) % 90), 16, C.inkSoft, 8) + rect(520, 322 + r * 84, 110, 16, C.inkSoft, 8) + rect(900, 318 + r * 84, 150 + ((r * 31) % 60), 24, C.violet, 12)).join('') +
      textLines(110, 244, 300, [0.5], C.white, 0, 14) +
      rect(520, 244, 120, 14, C.white, 7) +
      rect(900, 244, 160, 14, C.white, 7) +
      textLines(80, 668, 900, [0.9, 0.62, 0.78], C.line, 30, 12),
  )

const outputCode = () =>
  svg(
    1280,
    800,
    rect(0, 0, 1280, 800, C.navy) +
      rect(0, 0, 1280, 56, C.dusk) +
      circle(34, 28, 8, C.coral) +
      circle(60, 28, 8, C.butter) +
      circle(86, 28, 8, C.green) +
      // twelve code lines: line number, indent, then coloured tokens
      Array.from({ length: 13 }, (_, i) => {
        const y = 100 + i * 52
        const indent = [0, 1, 1, 2, 2, 2, 1, 0, 0, 1, 2, 1, 0][i] * 48
        const x = 150 + indent
        const colors = [C.violetSoft, C.butter, C.mint, C.sky, C.blush]
        return (
          rect(60, y, 40, 12, C.inkSoft, 6) +
          rect(x, y, 90 + ((i * 47) % 120), 14, colors[i % 5], 7) +
          rect(x + 120 + ((i * 47) % 120), y, 120 + ((i * 29) % 160), 14, colors[(i + 2) % 5], 7) +
          (i % 3 === 0 ? rect(x + 400 + ((i * 17) % 80), y, 80, 14, C.coral, 7) : '')
        )
      }).join('') +
      rect(60, 740, 1160, 4, C.dusk),
  )

// 3 and 4: app screenshots of a project, 1280x800.
const appRecipes = () =>
  svg(
    1280,
    800,
    rect(0, 0, 1280, 800, C.paper) +
      rect(0, 0, 260, 800, C.white) +
      circle(60, 60, 24, C.violet) +
      [0, 1, 2, 3, 4].map((i) => rect(36, 150 + i * 70, i === 0 ? 190 : 150, 22, i === 0 ? C.violetSoft : C.line, 11)).join('') +
      rect(300, 40, 520, 52, C.white, 26) +
      rect(1060, 40, 160, 52, C.violet, 26) +
      // a grid of recipe cards, each with a coloured plate and two text lines
      [0, 1, 2, 3, 4, 5]
        .map((i) => {
          const x = 300 + (i % 3) * 312
          const y = 140 + Math.floor(i / 3) * 320
          const tint = [C.butter, C.sky, C.mint, C.blush, C.violetSoft, C.butter][i]
          return rect(x, y, 288, 288, C.white, 20) + rect(x + 16, y + 16, 256, 150, tint, 14) + circle(x + 144, y + 91, 46, C.white) + textLines(x + 20, y + 196, 248, [0.8, 0.5], C.inkSoft, 28, 12) + rect(x + 20, y + 252, 90, 18, C.violet, 9)
        })
        .join(''),
  )

const appTimer = () =>
  svg(
    1280,
    800,
    rect(0, 0, 1280, 800, C.white) +
      rect(0, 0, 1280, 90, C.violet) +
      rect(40, 34, 160, 22, C.white, 11) +
      // a countdown ring: a big circle with a thick ring, built from two discs and a wedge-free arc of dots
      circle(640, 430, 250, C.violetSoft) +
      circle(640, 430, 200, C.white) +
      Array.from({ length: 30 }, (_, i) => {
        const a = (i / 40) * Math.PI * 2 - Math.PI / 2
        return circle(Math.round(640 + 225 * Math.cos(a)), Math.round(430 + 225 * Math.sin(a)), 17, C.violet)
      }).join('') +
      rect(540, 400, 200, 56, C.ink, 14) +
      rect(150, 690, 260, 64, C.line, 32) +
      rect(510, 690, 260, 64, C.violet, 32) +
      rect(870, 690, 260, 64, C.line, 32),
  )

// 5 to 7: the "photo" post, three flat landscapes 1200x800 (day, dusk, night).
const landscape = (sky, sun, far, near, ground, size) =>
  svg(
    1200,
    800,
    rect(0, 0, 1200, 800, sky) +
      circle(size.sunX, size.sunY, size.sunR, sun) +
      poly('0,560 220,330 420,520 640,300 880,540 1060,380 1200,500 1200,800 0,800', far) +
      poly('0,640 300,470 560,620 820,440 1200,660 1200,800 0,800', near) +
      rect(0, 700, 1200, 100, ground) +
      // a few flat trees
      [140, 330, 930, 1060]
        .map((x) => poly(`${x},700 ${x + 40},610 ${x + 80},700`, ground) + poly(`${x + 6},650 ${x + 40},560 ${x + 74},650`, ground))
        .join(''),
  )
const photoDay = () => landscape(C.sky, C.butter, C.mint, '#7fcfa8', C.green, { sunX: 930, sunY: 190, sunR: 90 })
const photoDusk = () => landscape(C.blush, C.coral, C.violetSoft, '#8a74e8', C.dusk, { sunX: 270, sunY: 330, sunR: 120 })
const photoNight = () => landscape(C.night, C.butter, C.dusk, C.navy, '#0a1126', { sunX: 960, sunY: 170, sunR: 70 })

/** A night sky needs stars; they are added to the same SVG. */
const withStars = (s) => s.replace('</svg>', [[120, 90], [310, 200], [520, 70], [700, 160], [860, 60], [1100, 260], [240, 300]].map(([x, y]) => circle(x, y, 5, C.white)).join('') + '</svg>')

// Avatars, 256x256: abstract flat shapes in one tint each. No face.
const avatar = (bg, a, b, c) =>
  svg(256, 256, rect(0, 0, 256, 256, bg) + circle(128, 128, 84, a) + poly('128,52 204,180 52,180', b) + circle(128, 128, 30, c))

// The GIF: 480x300, a bar chart that grows then resets, 6 frames.
const gifFrame = (step) => {
  const heights = [60, 110, 80, 150, 120, 190]
  const bars = heights
    .map((h, i) => {
      const shown = Math.round(h * Math.max(0, Math.min(1, (step + 1) / 5 - i * 0.12)))
      return rect(50 + i * 68, 250 - shown, 48, shown, [C.violet, C.coral, C.green, C.violet, C.coral, C.green][i], 8)
    })
    .join('')
  return svg(480, 300, rect(0, 0, 480, 300, C.paper) + rect(30, 250, 420, 4, C.line) + rect(30, 24, 120, 14, C.inkSoft, 7) + bars)
}

const raw = async (s) => sharp(Buffer.from(s)).ensureAlpha().raw().toBuffer({ resolveWithObject: true })

const manifest = []
async function add(id, file, mime, bytes, width, height) {
  const thumb = await makeThumbnail(bytes, mime)
  const thumbFile = `thumbs/${id}.webp`
  await writeFile(new URL(file, out), bytes)
  await writeFile(new URL(thumbFile, out), thumb.body)
  manifest.push({
    id,
    file,
    mime,
    width,
    height,
    bytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    thumbFile,
    thumbBytes: thumb.body.length,
  })
}

const webp = (s, quality = 82) => sharp(Buffer.from(s)).webp({ quality, smartSubsample: false }).toBuffer()

await mkdir(new URL('thumbs/', out), { recursive: true })

const posts = [
  ['seed-out-table', outputTable()],
  ['seed-out-code', outputCode()],
  ['seed-app-recipes', appRecipes()],
  ['seed-app-timer', appTimer()],
  ['seed-photo-day', photoDay()],
  ['seed-photo-dusk', photoDusk()],
  ['seed-photo-night', withStars(photoNight())],
]
for (const [id, s] of posts) {
  const [, w, h] = /width="(\d+)" height="(\d+)"/.exec(s)
  await add(id, `${id}.webp`, 'image/webp', await webp(s), Number(w), Number(h))
}

const avatars = [
  ['seed-avatar-maya', avatar(C.sky, C.violet, C.butter, C.white)],
  ['seed-avatar-yael', avatar(C.mint, C.coral, C.violetSoft, C.ink)],
  ['seed-avatar-sofia', avatar(C.blush, C.navy, C.mint, C.butter)],
]
for (const [id, s] of avatars) await add(id, `${id}.webp`, 'image/webp', await webp(s, 85), 256, 256)

const frames = await Promise.all([0, 1, 2, 3, 4, 5].map((i) => raw(gifFrame(i))))
const [{ info }] = frames
const gif = await sharp(Buffer.concat(frames.map((f) => f.data)), { raw: { width: info.width, height: info.height * frames.length, channels: 4, pageHeight: info.height } })
  .gif({ loop: 0, delay: [120, 120, 120, 120, 120, 600], colours: 16, dither: 0 })
  .toBuffer()
await add('seed-gif-chart', 'seed-gif-chart.gif', 'image/gif', gif, info.width, info.height)

await writeFile(new URL('manifest.json', out), `${JSON.stringify(manifest, null, 2)}\n`)
const total = manifest.reduce((sum, m) => sum + m.bytes + m.thumbBytes, 0)
console.log(`${manifest.length} images, ${total} bytes with thumbnails`)
