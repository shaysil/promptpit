# Media fixtures

Tiny files for `shared/rules/media.ts` (IM.3), each at most 2 KB. They are headers with minimal payloads: enough for
magic-byte sniffing, **not** decodable images (except the 1 x 1 GIF frames).

- Made by `build.ts` (byte arrays, no dependency, no Node API) and written with `node scripts/write-media-fixtures.ts`.
- `scripts/media-fixtures.test.ts` fails when a file here differs from the builder output, or is over 2 KB.
- `shared/rules/media.test.ts` builds the same bytes inline from `build.ts`. Server tests (`api/`) may read the files.

| File | What it is |
|---|---|
| `webp-vp8.webp` | lossy WebP, 30 x 20 |
| `webp-vp8l.webp` | lossless WebP, 31 x 21 |
| `webp-vp8x.webp` | extended WebP (VP8X) holding a lossy still, 40 x 30 |
| `webp-vp8x-animated.webp` | VP8X with the animation flag, ANIM and one ANMF frame, 40 x 30 |
| `riff-webp-10-bytes.webp` | `RIFF`, a size, `WEBP`, nothing else (10-byte hostile header, 12 bytes with the size) |
| `riff-html.webp` | `RIFF....WEBP` followed by HTML |
| `animated.gif` | GIF89a, 40 x 30 screen, NETSCAPE loop extension, two frames |
| `two-frames-no-loop.gif` | two image descriptors, no loop extension |
| `single-frame.gif` | one frame |
| `gif-header-on-jpeg.gif` | a GIF header and screen descriptor followed by JPEG bytes (polyglot, refused) |
| `big-color-table.gif` | animated GIF with a 256-entry global color table: the loop extension lies past the 64-byte head, so `animated` reads `false` |
| `image.png` / `animated.png` | PNG 64 x 48 (valid IHDR CRC) / the same with an `acTL` chunk (APNG) |
| `image.jpg` / `long-exif.jpg` | JPEG 50 x 40 / one whose EXIF segment pushes the frame header past 64 bytes |
| `image.svg`, `page.html` | text that must never be taken for an image |
