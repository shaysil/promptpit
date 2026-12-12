// Images on the server (PLAN IM.9, IM-spec "Upload, check and read"). A ticket (`requestUpload`) inserts a pending `media`
// row and returns a presigned POST to the staging key `uploads/<id>`; the browser sends the file straight to the bucket;
// `complete` checks that object, copies it to `media/<id>` only if it is still the one it checked, and
// only then makes the row `ready`. The app server never decodes an image.
// Each function takes the acting person from the route's `requireMember`, never from input. Server-only; takes an
// injected Db and an optional BlobStore (undefined = no storage configured).
import { and, count, eq, gt, gte, isNull, lt, sql } from 'drizzle-orm'
import type { MediaWire, UploadRequest, UploadTicketWire } from '../../../shared/data-api.ts'
import { DataError } from '../../../shared/domain/errors.ts'
import { newId } from '../../../shared/domain/ids.ts'
import { checkUpload, limitFor, mediaKey, MEDIA_LIMITS, sniffImage, thumbKey, uploadKey } from '../../../shared/rules/media.ts'
import type { SessionUser } from '../../_auth/session.ts'
import type { Db } from '../../_db/client.ts'
import { media, mediaUploads, type MediaRow } from '../../_db/schema.ts'
import type { BlobStore } from '../../_lib/blob-store.ts'
import { lockPerson } from './locks.ts'

/** Tickets one person may take: 30 in any 10 minutes (counted from `media_uploads`, so discarded uploads count). */
export const RATE_UPLOADS = { max: 30, windowMin: 10 } as const

const DAY_MS = 24 * 60 * 60_000
/** Unattached rows older than this are deleted when their owner asks for a new ticket. */
const UNATTACHED_TTL_MS = DAY_MS
/** `media_uploads` rows older than this are pruned on insert (the monthly cap needs only the current UTC month). */
const UPLOAD_LOG_DAYS = 40

/** A thumbnail is first looked for this long after the upload (the Lambda needs a moment). */
export const THUMB_FIRST_CHECK_MS = 10_000
/** At most one look for a thumbnail per media id in this time. */
export const THUMB_CHECK_EVERY_MS = 60_000
/** Without a thumbnail this long after the upload was confirmed, the media has none (the grid then shows the original). */
export const THUMB_GIVE_UP_MS = 5 * 60_000

export type ThumbState = 'unknown' | 'ready' | 'none'

/**
 * The thumbnail state after a look. `headFound` is the answer of `head(thumbKey)`; `undefined` = no look was made.
 * Found -> ready. Missing at least 5 minutes after `readyAt` (when `complete` confirmed the object, which is when the
 * Lambda's clock starts; the ticket may be older) -> none. Anything else stays unknown. `ready` and `none` stay.
 */
export function nextThumbState(m: { thumb: ThumbState; readyAt: Date }, now: Date, headFound?: boolean): ThumbState {
  if (m.thumb !== 'unknown') return m.thumb
  if (headFound === true) return 'ready'
  if (headFound === false && now.getTime() - m.readyAt.getTime() >= THUMB_GIVE_UP_MS) return 'none'
  return 'unknown'
}

/** When each media id's thumbnail was last looked for (in memory: the throttle is per process and may repeat after a restart). */
const lastThumbLook = new Map<string, number>()
const THUMB_LOOKS_MAX = 5000

const paused = (message: string) => new DataError('conflict', message, 'uploads_paused')
const invalidMedia = (message: string) => new DataError('invalid', message, 'media_invalid')

const wire = (r: MediaRow): MediaWire => ({
  id: r.id,
  kind: r.kind as MediaWire['kind'],
  mime: r.mime as MediaWire['mime'],
  width: r.width,
  height: r.height,
  bytes: r.bytes,
})

/** Failure to delete objects never fails a request: the object is left for `npm run media:orphans` (IM.11). Name only, never a message. */
async function deleteObjects(blobs: BlobStore | undefined, keys: string[]): Promise<void> {
  if (!blobs) return
  try {
    await blobs.delete(keys)
  } catch (error) {
    console.error(`[api] media delete failed ${error instanceof Error ? error.name : typeof error}`)
  }
}

export function createMediaServer(db: Db, blobs: BlobStore | undefined, opts: { now?: () => Date } = {}) {
  const now = () => opts.now?.() ?? new Date()
  const storage = (): BlobStore => {
    if (!blobs) throw paused('Image uploads are paused: image storage is not set up.')
    return blobs
  }

  /** The owner's media row, or `not_found` (also for someone else's: no leak of what exists). */
  async function owned(me: SessionUser, id: string): Promise<MediaRow> {
    const [row] = await db.select().from(media).where(eq(media.id, id))
    if (!row || row.ownerId !== me.userId) throw new DataError('not_found', 'Image not found')
    return row
  }

  return {
    /**
     * Checks the declared limits, the rate, the person's quota and the shared caps, then inserts a pending row and a
     * ticket row and returns the presigned POST (valid 10 minutes). Everything that counts runs under one advisory lock,
     * so two requests at the edge of a cap can't both pass: the person's row lock first, then the global lock.
     */
    async requestUpload(me: SessionUser, input: UploadRequest): Promise<UploadTicketWire> {
      const store = storage()
      const problem = checkUpload(input)
      if (problem === 'too_large') throw invalidMedia('This image is too large.')
      if (problem === 'bad_dimensions') throw invalidMedia('This image has the wrong size.')
      if (problem === 'bad_type') throw invalidMedia('This image type is not supported.')

      const at = now()
      const id = newId()
      // Rows nobody attached within a day are gone (their objects expire by the bucket's lifecycle rule). Before and outside
      // the transaction, so that a request the rate limit or a cap then refuses still sweeps (a refusal rolls back its transaction).
      await db
        .delete(media)
        .where(and(eq(media.ownerId, me.userId), isNull(media.attachedAt), lt(media.createdAt, new Date(at.getTime() - UNATTACHED_TTL_MS))))
      await db.transaction(async (tx) => {
        await lockPerson(tx, me.userId)
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext('media-quota'))`)

        const since = new Date(at.getTime() - RATE_UPLOADS.windowMin * 60_000)
        const [recent] = await tx
          .select({ n: count() })
          .from(mediaUploads)
          .where(and(eq(mediaUploads.userId, me.userId), gt(mediaUploads.createdAt, since)))
        if ((recent?.n ?? 0) >= RATE_UPLOADS.max) throw new DataError('rate_limited', 'You are uploading too fast. Try again in a few minutes.')

        await tx.delete(mediaUploads).where(lt(mediaUploads.createdAt, new Date(at.getTime() - UPLOAD_LOG_DAYS * DAY_MS)))

        // Ready and pending rows both count; thumbnails never do; seed rows count toward no quota.
        const [mine] = await tx
          .select({ n: sql<number>`coalesce(sum(${media.bytes}), 0)::float8` })
          .from(media)
          .where(and(eq(media.ownerId, me.userId), eq(media.isSeed, false)))
        if ((mine?.n ?? 0) + input.bytes > MEDIA_LIMITS.personQuota) {
          throw new DataError('conflict', "You've used your 40 MB of images. Delete some older image posts to add new ones.", 'quota_exceeded')
        }
        const [cohort] = await tx
          .select({ n: sql<number>`coalesce(sum(${media.bytes}), 0)::float8` })
          .from(media)
          .where(eq(media.isSeed, false))
        if ((cohort?.n ?? 0) + input.bytes > MEDIA_LIMITS.totalCap) throw paused('Image uploads are paused: the shared storage is full. Tell the course admin.')
        const monthStart = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1))
        const [month] = await tx.select({ n: count() }).from(mediaUploads).where(gte(mediaUploads.createdAt, monthStart))
        if ((month?.n ?? 0) >= MEDIA_LIMITS.monthlyUploads) throw paused('Image uploads are paused: the shared storage is full. Tell the course admin.')

        await tx.insert(media).values({
          id,
          ownerId: me.userId,
          kind: input.kind,
          mime: input.mime,
          width: input.width,
          height: input.height,
          bytes: input.bytes,
          status: 'pending',
          thumb: 'unknown',
          createdAt: at,
          isSeed: false,
        })
        await tx.insert(mediaUploads).values({ id, userId: me.userId, createdAt: at })
      })

      try {
        const upload = await store.presignUpload({ key: uploadKey(id), mime: input.mime, maxBytes: limitFor(input.kind, input.mime) })
        return { mediaId: id, upload }
      } catch (error) {
        // No ticket reached the browser: take the row back (the log row stays, as for any ticket).
        await db.delete(media).where(eq(media.id, id))
        throw error
      }
    },

    /**
     * Checks what arrived at the staging key `uploads/<id>` against what the ticket promised: size not above the declared
     * one, the exact type, the magic bytes of the first 64 bytes and the header's width and height equal to the declared
     * ones (and inside the limits). Then it copies the object to `media/<id>` only if the staging object still has the ETag
     * it checked (a presigned POST can be used again until it expires, so the bytes could have changed since), and deletes
     * the staging object. Any mismatch, or a changed ETag, deletes the objects and the row and answers `media_invalid`. An
     * object that has not arrived yet is `media_invalid` too, and the row stays so the browser can try again. Idempotent
     * once ready. Nothing but this copy ever writes `media/<id>`, and nothing serves `uploads/<id>`.
     */
    async complete(me: SessionUser, id: string): Promise<MediaWire> {
      const store = storage()
      const row = await owned(me, id)
      if (row.status === 'ready') return wire(row)

      const staging = uploadKey(id)
      const final = mediaKey(id)
      /** Deletes the row and, if this call removed it, the objects (if a parallel `complete` made it ready, they are its). */
      const refuse = async (message: string): Promise<never> => {
        // The row first, so that an object delete that fails (logged, left for media:orphans) cannot leave a pending row.
        const removed = await db
          .delete(media)
          .where(and(eq(media.id, id), eq(media.status, 'pending')))
          .returning({ id: media.id })
        if (removed.length > 0) await deleteObjects(store, [staging, final, thumbKey(id)])
        throw invalidMedia(message)
      }
      const markReady = async (bytes: number): Promise<MediaWire> => {
        const [ready] = await db
          .update(media)
          .set({ status: 'ready', bytes, thumbCheckedAt: now() })
          .where(and(eq(media.id, id), eq(media.status, 'pending')))
          .returning()
        // A parallel `complete` got there first: the row is ready either way.
        return wire(ready ?? (await owned(me, id)))
      }

      const head = await store.head(staging)
      if (!head) {
        // An earlier `complete` may have copied and deleted the staging object and then failed to mark the row: what is in
        // `media/<id>` was checked before it was copied (nothing else writes there).
        const copied = await store.head(final)
        if (copied) return markReady(copied.bytes)
        throw invalidMedia('The image has not arrived yet. Try again in a moment.')
      }

      const mime = row.mime as MediaWire['mime']
      const kind = row.kind as MediaWire['kind']
      const sniffed = sniffImage(await store.readHead(staging, MEDIA_LIMITS.headBytes))
      const expectedFormat = mime === 'image/webp' ? 'webp' : 'gif'
      const ok =
        head.bytes >= 1 &&
        head.bytes <= row.bytes &&
        head.contentType === mime &&
        sniffed !== null &&
        sniffed.format === expectedFormat &&
        sniffed.width === row.width &&
        sniffed.height === row.height &&
        checkUpload({ kind, mime, bytes: head.bytes, width: sniffed.width, height: sniffed.height }) === null
      if (!ok) return refuse('This file is not a valid image and was refused.')

      // Only the object that was checked is copied. A changed ETag (the POST was used again) or a vanished staging object is a refusal.
      if (!(await store.copyIfMatch(staging, final, head.etag))) {
        const [current] = await db.select().from(media).where(eq(media.id, id))
        if (current?.status === 'ready') return wire(current) // a parallel `complete` copied it first
        return refuse('The file changed while it was being checked and was refused.')
      }
      const done = await markReady(head.bytes)
      await deleteObjects(store, [staging])
      return done
    },

    /**
     * The bucket key a reader is sent to. Attached images (post images, avatars) are for every member; pending and
     * unattached ones only for their owner; anything else is `not_found`. `thumb` asks for the thumbnail: the state
     * machine looks for it (once a minute per id, from 10 s after the upload) and falls back to the original.
     */
    async readKey(me: SessionUser, id: string, variant?: 'thumb'): Promise<string> {
      if (!blobs) throw new DataError('not_found', 'Image not found')
      const [row] = await db.select().from(media).where(eq(media.id, id))
      if (!row) throw new DataError('not_found', 'Image not found')
      if (row.ownerId !== me.userId && (row.attachedAt === null || row.status !== 'ready')) throw new DataError('not_found', 'Image not found')
      if (variant !== 'thumb' || row.status !== 'ready') return mediaKey(id)

      let thumb = row.thumb as ThumbState
      const at = now()
      // `thumbCheckedAt` is when `complete` confirmed the object while the state is unknown, and when it was decided after.
      const readyAt = row.thumbCheckedAt ?? row.createdAt
      const age = at.getTime() - readyAt.getTime()
      const last = lastThumbLook.get(id)
      if (thumb === 'unknown' && age >= THUMB_FIRST_CHECK_MS && (last === undefined || at.getTime() - last >= THUMB_CHECK_EVERY_MS)) {
        if (lastThumbLook.size >= THUMB_LOOKS_MAX) lastThumbLook.clear()
        lastThumbLook.set(id, at.getTime())
        let found: boolean | undefined
        try {
          found = (await blobs.head(thumbKey(id))) !== null
        } catch (error) {
          // The bucket refused or did not answer (403, throttling, network): the original does for now, and the throttle
          // above makes the next look a minute away. Name only, never a message.
          console.error(`[api] thumbnail check failed ${error instanceof Error ? error.name : typeof error}`)
        }
        if (found !== undefined) {
          thumb = nextThumbState({ thumb, readyAt }, at, found)
          if (thumb !== 'unknown') {
            await db
              .update(media)
              .set({ thumb, thumbCheckedAt: at })
              .where(and(eq(media.id, id), eq(media.thumb, 'unknown')))
          }
        }
      }
      return thumb === 'ready' ? thumbKey(id) : mediaKey(id)
    },

    /** The signed GET URL of `key`, for the 302. */
    signedUrl(key: string): Promise<string> {
      if (!blobs) throw new DataError('not_found', 'Image not found')
      return blobs.signedGetUrl(key, now())
    },

    /**
     * Discards the owner's own unattached image: the row first, then the objects (a failed object delete is logged and
     * left for `media:orphans`). Attached media goes with its post or avatar (IM.10), never through here.
     */
    async remove(me: SessionUser, id: string): Promise<void> {
      const row = await owned(me, id)
      if (row.attachedAt !== null) throw new DataError('conflict', 'This image is in use. Remove it from its post first.')
      const gone = await db
        .delete(media)
        .where(and(eq(media.id, id), isNull(media.attachedAt)))
        .returning({ id: media.id })
      if (gone.length === 0) throw new DataError('conflict', 'This image is in use. Remove it from its post first.')
      lastThumbLook.delete(id)
      await deleteObjects(blobs, [uploadKey(id), mediaKey(id), thumbKey(id)])
    },
  }
}
