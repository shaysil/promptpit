# Image pipeline fixtures (IM.13)

Four small files for `tests/e2e/image-pipeline.spec.ts` and `src/lib/image/process.test.ts`. All are under 10 KB and were made by `make-fixtures.py` in this folder (Python 3 with Pillow: `python3 make-fixtures.py <this folder>`). Do not edit them by hand.

| File | What it is |
|---|---|
| `rotated-gps.jpg` | 600x400 stored (landscape), EXIF `Orientation = 6` (shows as 400x600 portrait), a GPS position (`GPSInfo` IFD, 32 N, 34 E), a camera make and an XMP packet. A red block sits at the stored top-left corner, so a correct rotation puts it at the top-right of the upright image. |
| `one-frame.gif` | 64x48, one frame. The pipeline re-encodes it as WebP. |
| `animated.gif` | The same picture with a second frame (looping, 200 ms). The pipeline keeps it byte for byte. |
| `sample.heic` | Only a 64-byte header: an ISO-BMFF `ftyp` box with the brand `heic`. It is not a decodable image. The pipeline refuses it from its magic bytes, which is all the test needs. |

The big inputs are **not** committed. The tests make them when they run:

- 4000x3000 PNG: drawn on an `OffscreenCanvas` in the page and encoded with `convertToBlob`.
- 2.5 MB animated GIF: `animated.gif` with a GIF comment extension of 2.5 MB put before its trailer (still a valid GIF with 2 frames).
- 16 MB JPEG: a JPEG signature followed by zero bytes (the pipeline refuses it by size, before it reads further).
