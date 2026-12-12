// The device image pipeline (IM-spec §1): what a picked file becomes before it is uploaded. Load it lazily
// (`import('@/lib/image/process')`) from the composer and the avatar cropper; it must stay out of the feed route's
// bundle (`npm run size`).
//
//   input > 15 MB                       -> ImageError 'too_large_input'
//   not JPEG, PNG, WebP or GIF (magic bytes, so HEIC too)
//     or the browser cannot decode it   -> ImageError 'unsupported'
//   GIF with 2 or more frames (post)    -> kept byte for byte; over 2 MB -> 'gif_too_large'. No side limit.
//   everything else (a still image, a 1-frame GIF, the first frame of an APNG or animated WebP, an avatar)
//                                       -> upright WebP, longest side <= 1600 px (never upscaled), quality 0.82, then
//                                          0.6 once if over 1.5 MB, else 'too_large_output'. EXIF, GPS and XMP are gone.
//   avatar                              -> exactly 256 x 256, from the crop box (or the centre square)
//
// Animation is decided by counting the GIF's image descriptors over the whole file (gif.ts): the 64-byte `sniffImage`
// flag is only a guess. Decoding and encoding run in a Worker when the browser has `OffscreenCanvas`, and on the main
// thread otherwise.
import { MEDIA_LIMITS, sniffImage, type MediaKind } from '@shared/rules/media.ts'
import { countGifFrames } from './gif.ts'
import type { WorkerAnswer } from './process.worker.ts'
import { render, type RenderJob, type Rendered } from './render.ts'
import { ImageError, type CropBox, type ProcessedImage } from './types.ts'

export { clampCrop, centerCrop } from './crop.ts'
export { ImageError } from './types.ts'
export type { CropBox, ImageErrorCode, ProcessedImage } from './types.ts'

async function readBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') return new Uint8Array(await blob.arrayBuffer())
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer))
    reader.onerror = () => reject(reader.error)
    reader.readAsArrayBuffer(blob)
  })
}

/** Runs the job in a module Worker. Resolves `null` when the worker cannot run (not an image problem), so the caller falls back. */
function renderInWorker(job: RenderJob): Promise<Rendered | null> {
  return new Promise((resolve, reject) => {
    let worker: Worker
    try {
      worker = new Worker(new URL('./process.worker.ts', import.meta.url), { type: 'module' })
    } catch {
      resolve(null)
      return
    }
    worker.onmessage = (event: MessageEvent<WorkerAnswer>) => {
      worker.terminate()
      const answer = event.data
      if (answer.ok) resolve({ blob: answer.blob, width: answer.width, height: answer.height })
      else if (answer.code) reject(new ImageError(answer.code))
      else resolve(null)
    }
    worker.onerror = () => {
      worker.terminate()
      resolve(null)
    }
    worker.postMessage(job)
  })
}

export async function processImage(file: Blob, kind: MediaKind, crop?: CropBox): Promise<ProcessedImage> {
  if (file.size > MEDIA_LIMITS.inputMaxBytes) throw new ImageError('too_large_input')
  const head = await readBytes(file.slice(0, MEDIA_LIMITS.headBytes))
  const sniffed = sniffImage(head)
  if (!sniffed) throw new ImageError('unsupported')

  if (sniffed.format === 'gif' && kind === 'post') {
    // The whole file is read (it is at most 15 MB) because only the whole file tells one frame from many.
    if (countGifFrames(await readBytes(file)) >= 2) {
      if (file.size > MEDIA_LIMITS.gifMaxBytes) throw new ImageError('gif_too_large')
      return {
        blob: file.slice(0, file.size, 'image/gif'),
        mime: 'image/gif',
        width: sniffed.width,
        height: sniffed.height,
      }
    }
  }

  const job: RenderJob = { file, kind, ...(crop ? { crop } : {}) }
  const inWorker = typeof OffscreenCanvas !== 'undefined' && typeof Worker !== 'undefined'
  const { blob, width, height } = (inWorker ? await renderInWorker(job) : null) ?? (await render(job))
  return { blob, mime: 'image/webp', width, height }
}
