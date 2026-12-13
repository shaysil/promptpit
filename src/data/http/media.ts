// Images, on the device side of the data layer (PLAN IM.14, IM-spec "Client"). `upload` asks the server for a ticket, sends the
// file straight to the bucket with the ticket's presigned POST (XHR, because `fetch` reports no upload progress), then asks the
// server to check it (`complete`). The bucket request is a storage request, so it lives here too (SPEC §8.3).
import { z } from 'zod'
import { DATA_ROUTES, mediaCohortSchema, mediaUsageSchema, mediaWireSchema, uploadTicketSchema, type MediaCohortWire, type MediaUsageWire } from '@shared/data-api.ts'
import { DataError } from '@shared/domain/errors.ts'
import type { MediaKind } from '@shared/rules/media.ts'
import type { ProcessedImage } from '@/lib/image/types'
import type { MediaRepo } from '../repos'
import { orUndefined, type HttpContext } from './context'
import { keys } from './keys'

/** The bucket gets the whole file in one request: allow a slow phone connection a couple of minutes. */
const BUCKET_TIMEOUT_MS = 120_000
/** `complete` is tried this many times in all when the answer means "try again" (not arrived yet, or the row is busy). */
const COMPLETE_TRIES = 3
const COMPLETE_RETRY_MS = 600

const removed = z.object({ ok: z.literal(true) })

const abortError = () => new DOMException('The upload was stopped', 'AbortError')

/** Waits `ms`, or rejects `AbortError` at once when `signal` aborts. */
function pause(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError())
    const done = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', stop)
    }
    const stop = () => (done(), reject(abortError()))
    const timer = setTimeout(() => (done(), resolve()), ms)
    signal?.addEventListener('abort', stop)
  })
}

/**
 * The multipart POST to the bucket: the ticket's `fields` first and the file last (S3 ignores what follows `file`).
 * Resolves on a 2xx (S3 answers 204). Anything else is `upload_failed`; the body of a bucket error is never read or shown.
 */
function postToBucket(
  ticket: { url: string; fields: Record<string, string> },
  blob: Blob,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError())
    const form = new FormData()
    for (const [name, value] of Object.entries(ticket.fields)) form.append(name, value)
    form.append('file', blob)

    const xhr = new XMLHttpRequest()
    const stop = () => xhr.abort()
    const finish = (settle: () => void) => {
      signal?.removeEventListener('abort', stop)
      settle()
    }
    const failed = () => finish(() => reject(new DataError('server', 'The upload failed', 'upload_failed')))
    xhr.open('POST', ticket.url)
    xhr.timeout = BUCKET_TIMEOUT_MS
    xhr.upload.onprogress = (event) => {
      // Held below 1: the end of the bytes is not the end of the upload; `load` says the bucket answered.
      if (event.lengthComputable && event.total > 0) onProgress(Math.min(event.loaded / event.total, 0.99))
    }
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? finish(resolve) : failed())
    xhr.onerror = failed
    xhr.ontimeout = failed
    xhr.onabort = () => finish(() => reject(abortError()))
    signal?.addEventListener('abort', stop)
    xhr.send(form)
  })
}

/**
 * Whether a media id is still there for its owner (a draft keeps ids, and the server sweeps old unattached rows): a HEAD of
 * the read route that is not followed (the 302 goes to the bucket). `undefined` when that cannot be told (offline, a server
 * error): the draft then keeps the id.
 */
export function mediaExists(fetchImpl?: typeof fetch) {
  return async (mediaId: string): Promise<boolean | undefined> => {
    try {
      const send = fetchImpl ?? fetch
      const response = await send(new URL(DATA_ROUTES.media(mediaId), window.location.origin).href, {
        method: 'HEAD',
        redirect: 'manual',
        credentials: 'same-origin',
      })
      if (response.status === 404) return false
      // 302 (a redirect that is not followed shows as status 0 `opaqueredirect` in a browser) means the image exists.
      if (response.status === 302 || response.type === 'opaqueredirect' || response.ok) return true
      return undefined
    } catch {
      return undefined
    }
  }
}

export function createMedia(ctx: HttpContext, opts: { retryMs?: number } = {}): MediaRepo {
  const retryMs = opts.retryMs ?? COMPLETE_RETRY_MS

  /**
   * `complete` with its two "try again" answers handled. `media_invalid` means the image has not arrived (the row stays, so a
   * retry can work) or was refused (the row is gone, so the retry answers `not_found`). The server's text is never read, so
   * the retry tells them apart: `media_invalid` and then `not_found` is a refusal; `media_invalid` every time is an upload
   * that never arrived. A `conflict` with no reason is the row lock timing out.
   */
  async function complete(mediaId: string, signal?: AbortSignal) {
    let refused: DataError | undefined
    const call = () => ctx.call('POST', DATA_ROUTES.mediaComplete(mediaId), mediaWireSchema)
    for (let attempt = 1; ; attempt++) {
      try {
        return await call()
      } catch (error) {
        if (!(error instanceof DataError)) throw error
        if (error.code === 'not_found' && refused) throw refused
        const again = error.reason === 'media_invalid' || (error.code === 'conflict' && error.reason === undefined)
        if (!again) throw error
        if (error.reason === 'media_invalid') refused = error
        if (attempt >= COMPLETE_TRIES) {
          if (error.reason !== 'media_invalid') throw error
          // `media_invalid` on the last try: one more call tells "refused" (the row is gone: `not_found`) from "never arrived".
          try {
            return await call()
          } catch (last) {
            if (last instanceof DataError && last.code === 'not_found') throw error
            throw new DataError('server', 'The upload did not arrive', 'upload_failed')
          }
        }
        await pause(retryMs * attempt, signal)
      }
    }
  }

  /** Discards a pending or unused upload in the background: its errors are ignored (the server sweeps it after 24 h). */
  function discard(mediaId: string): void {
    void remove(mediaId).catch(() => undefined)
  }

  async function remove(mediaId: string): Promise<void> {
    // Already swept or discarded: the person wanted it gone.
    await orUndefined(ctx.call('DELETE', DATA_ROUTES.media(mediaId), removed))
    ctx.invalidate(keys.mediaUsage, keys.mediaCohort)
  }

  return {
    async process(file, kind, crop) {
      // Loaded on first use: the pipeline, its worker and the GIF reader are not part of the first screen.
      const { processImage } = await import('@/lib/image/process')
      return processImage(file, kind, crop)
    },

    async upload(image: ProcessedImage, kind: Exclude<MediaKind, 'message'>, onProgress, signal) {
      onProgress(0)
      const ticket = await ctx.call('POST', DATA_ROUTES.mediaUploads(), uploadTicketSchema, {
        kind,
        mime: image.mime,
        bytes: image.blob.size,
        width: image.width,
        height: image.height,
      })
      // Everything from here on leaves a pending row that counts toward the quota for 24 h: a failure or a stop discards it,
      // unless the server already refused it (the row is gone, `media_invalid`) or says it does not exist.
      try {
        if (signal?.aborted) throw abortError()
        await postToBucket(ticket.upload, image.blob, onProgress, signal)
        const checked = await complete(ticket.mediaId, signal)
        // `complete` cannot be stopped once sent: if the person stopped meanwhile, the image that became ready is discarded.
        if (signal?.aborted) throw abortError()
        onProgress(1)
        ctx.invalidate(keys.mediaUsage, keys.mediaCohort)
        return checked
      } catch (error) {
        const gone = error instanceof DataError && (error.reason === 'media_invalid' || error.code === 'not_found')
        if (!gone) discard(ticket.mediaId)
        ctx.invalidate(keys.mediaUsage, keys.mediaCohort)
        throw error
      }
    },

    remove,

    urlFor: (mediaId, variant) => DATA_ROUTES.media(mediaId, variant),

    usage(): Promise<MediaUsageWire> {
      return ctx.call('GET', DATA_ROUTES.mediaUsage(), mediaUsageSchema)
    },

    cohort(): Promise<MediaCohortWire> {
      return ctx.call('GET', DATA_ROUTES.mediaCohort(), mediaCohortSchema)
    },
  }
}
