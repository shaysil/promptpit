// Images on the server (PLAN IM.9, IM-spec "Upload, check and read"). A ticket (`requestUpload`) inserts a pending `media`
// row and returns a presigned POST to the staging key `uploads/<id>`; the browser sends the file straight to the bucket;
// `complete` checks that object, copies it to `media/<id>` only if it is still the one it checked, and
// only then makes the row `ready`. The app server never decodes an image.
// Each function takes the acting person from the route's `requireMember`, never from input. Server-only; takes an
// injected Db and an optional BlobStore (undefined = no storage configured).
import { and, asc, count, eq, gt, gte, inArray, isNotNull, isNull, lt, or, sql } from 'drizzle-orm'
import type { MediaCohortWire, MediaUsageWire, MediaWire, UploadRequest, UploadTicketWire } from '../../../shared/data-api.ts'
import { DataError } from '../../../shared/domain/errors.ts'
import { newId } from '../../../shared/domain/ids.ts'
import { checkUpload, DB_STORE_TOTAL_CAP, limitFor, mediaKey, MEDIA_LIMITS, sniffImage, thumbKey, uploadKey, type MediaKind } from '../../../shared/rules/media.ts'
import type { SessionUser } from '../../_auth/session.ts'
import type { Db, Tx } from '../../_db/client.ts'
import { media, mediaUploads, messageImages, messages, type MediaRow } from '../../_db/schema.ts'
import type { BlobStore } from '../../_lib/blob-store.ts'
import { DbBlobStore } from '../../_lib/db-blob-store.ts'
import { visibleToSql } from './chat-visible.ts'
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

/** Postgres 55P03 `lock_not_available` (Drizzle wraps the driver error in `cause`): a `lock_timeout` ran out. */
function isLockTimeout(error: unknown): boolean {
  let current: unknown = error
  for (let depth = 0; depth < 5 && current && typeof current === 'object'; depth++) {
    if ((current as { code?: unknown }).code === '55P03') return true
    current = (current as { cause?: unknown }).cause
  }
  return false
}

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

/**
 * An unattached row this old is no longer attached: the bucket's lifecycle rule may already have expired its object (it
 * expires after 1 day, counted from the upload), and the row itself is swept after 24 h. One hour of margin.
 */
export const ATTACH_MAX_AGE_MS = UNATTACHED_TTL_MS - 60 * 60_000

/**
 * Locks the media rows of `ownerId` among `ids`, in id order, with one statement (`ORDER BY id FOR UPDATE`). Every writer that
 * touches several media rows of one person (attach, edit, delete of a post) calls this first and only then changes any row, so
 * two of them always take the same locks in the same order and can't deadlock. Only the person's own rows are locked: asking
 * for someone else's id never waits for their lock. A lock held for more than 3 s (`lock_timeout`, taken back to the default
 * right after, so the rest of the transaction is not limited) is a retryable `conflict`, as in `complete`.
 */
export async function lockMedia(tx: Tx, ownerId: string, ids: string[]): Promise<void> {
  if (ids.length === 0) return
  try {
    await tx.execute(sql`SET LOCAL lock_timeout = '3s'`) // ends with the transaction, so it is safe behind a pooler
    await tx
      .select({ id: media.id })
      .from(media)
      .where(and(inArray(media.id, ids), eq(media.ownerId, ownerId)))
      .orderBy(asc(media.id))
      .for('update')
    await tx.execute(sql`SET LOCAL lock_timeout = DEFAULT`)
  } catch (error) {
    if (isLockTimeout(error)) throw new DataError('conflict', 'These images are being changed right now. Try again in a moment.')
    throw error
  }
}

/**
 * Attaches ready, unattached media of `ownerId` and `kind` to something (a post or an avatar): sets `attached_at`. Runs in
 * the caller's transaction, so a later failure takes the marks back. The rows are locked first (`lockMedia`), then updated
 * with every condition in the one statement; a row that is someone else's, of the other kind, pending, already attached (a
 * second request won the race), too old or gone is not updated, and any such id makes the whole call `invalid` (400),
 * never a foreign-key error later. The caller tags the objects with `tagAttached` as the last statement of its transaction.
 */
export async function attachMedia(tx: Tx, ownerId: string, kind: MediaKind, ids: string[], at: Date): Promise<void> {
  if (ids.length === 0) return
  await lockMedia(tx, ownerId, ids)
  const done = await tx
    .update(media)
    .set({ attachedAt: at })
    .where(
      and(
        inArray(media.id, ids),
        eq(media.ownerId, ownerId),
        eq(media.kind, kind),
        eq(media.status, 'ready'),
        isNull(media.attachedAt),
        gt(media.createdAt, new Date(at.getTime() - ATTACH_MAX_AGE_MS)),
      ),
    )
    .returning({ id: media.id })
  if (done.length !== new Set(ids).size) throw new DataError('invalid', 'One of the images cannot be used. Upload it again.', 'media_invalid')
}

/**
 * Sets the `attached` tag on the originals and thumbnails of `ids` (originals first, the store's order rule; a missing
 * thumbnail is ignored). Call it BEFORE the transaction commits and as the LAST statement of its callback: nothing that can
 * fail on the input (a taken handle, a bad edit) then runs after it, so a refused request never tags anything. If the commit
 * itself then fails, an object stays tagged with no row (found by `npm run media:orphans`), and a posted image can never
 * lose its object to the lifecycle rule. `blobs` is only called when there are ids. With no storage configured an image
 * cannot be attached: `uploads_paused`.
 */
export async function tagAttached(blobs: () => BlobStore | undefined, ids: string[]): Promise<void> {
  if (ids.length === 0) return
  const store = blobs()
  if (!store) throw paused('Image uploads are paused: image storage is not set up.')
  await store.setStateTag(ids.flatMap((id) => [mediaKey(id), thumbKey(id)]), 'attached')
}

/**
 * Deletes the objects of media `ids` (original, thumbnail and any staging leftover) after their rows are gone. Failure is
 * logged by name only. `blobs` is only called when there are ids; with no storage the objects are left for the orphans script.
 */
export function deleteMediaObjects(blobs: () => BlobStore | undefined, ids: string[]): Promise<void> {
  if (ids.length === 0) return Promise.resolve()
  return deleteObjects(
    blobs(),
    ids.flatMap((id) => [uploadKey(id), mediaKey(id), thumbKey(id)]),
  )
}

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

  // The shared cap: the database store lives inside Neon's 0.5 GB, so it pauses uploads much sooner than a bucket does.
  const cohortCap = blobs instanceof DbBlobStore ? DB_STORE_TOTAL_CAP : MEDIA_LIMITS.totalCap

  return {
    /** What counts against the person's quota: their own ready and pending bytes, seed rows excluded (as in `requestUpload`). */
    async usage(me: SessionUser): Promise<MediaUsageWire> {
      const [mine] = await db
        .select({ n: sql<number>`coalesce(sum(${media.bytes}), 0)::float8` })
        .from(media)
        .where(
          and(
            eq(media.ownerId, me.userId),
            eq(media.isSeed, false),
            // An unattached row past the 24 h TTL is swept on the person's next ticket: it no longer counts.
            or(isNotNull(media.attachedAt), gte(media.createdAt, new Date(now().getTime() - UNATTACHED_TTL_MS))),
          ),
        )
      return { usedBytes: mine?.n ?? 0, quota: MEDIA_LIMITS.personQuota }
    },

    /** The cohort's stored bytes (seed rows excluded, as the cap counts them) and this UTC month's uploads, with their caps. The route checks the admin role. */
    async cohort(): Promise<MediaCohortWire> {
      const at = now()
      const [total] = await db
        .select({ n: sql<number>`coalesce(sum(${media.bytes}), 0)::float8` })
        .from(media)
        .where(eq(media.isSeed, false))
      const monthStart = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1))
      const [month] = await db.select({ n: count() }).from(mediaUploads).where(gte(mediaUploads.createdAt, monthStart))
      return { usedBytes: total?.n ?? 0, cap: cohortCap, uploadsThisMonth: month?.n ?? 0, uploadsCap: MEDIA_LIMITS.monthlyUploads }
    },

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
        if ((cohort?.n ?? 0) + input.bytes > cohortCap) throw paused('Image uploads are paused: the shared storage is full. Tell the course admin.')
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
     * it checked (a presigned POST can be used again until it expires, so the bytes could have changed since), deletes the
     * staging object and marks the row ready, in that order. Any mismatch, or a changed ETag, deletes the objects and the
     * row and answers `media_invalid`. An object that has not arrived yet is `media_invalid` too, and the row stays so the
     * browser can try again. Nothing but this copy ever writes `media/<id>`, and nothing serves `uploads/<id>`.
     *
     * One `complete` per id runs at a time: the whole call holds a row lock (`FOR UPDATE`, released at commit, so it is
     * safe under PgBouncer), and a call that gets the lock after another finds the row ready and returns it. Without that,
     * two calls with a re-POST between them could copy twice and replace a ready image, or reset its tag. The lock is held
     * across up to 4 S3 calls (head, a 64-byte read, copy, delete): normally well under a second. Each S3 call is bounded
     * (3 s to connect, 5 s per request, 2 attempts: 16 s at worst), so a holder lets go within about a minute even if S3
     * hangs. A caller that waits for the lock gives up after 3 s (`lock_timeout`) with a retryable `conflict`, so waiters
     * never pile up on the pool.
     *
     * If the copy worked and marking the row did not, a retry finds the staging object gone and `media/<id>` there, and
     * checks that object the same way before it marks the row ready.
     */
    async complete(me: SessionUser, id: string): Promise<MediaWire> {
      const store = storage()
      const staging = uploadKey(id)
      const final = mediaKey(id)

      /** True when the object at `key` is what the ticket promised (the same checks for a staging object and a recovered one). */
      const matches = async (row: MediaRow, key: string, head: { bytes: number; contentType: string }): Promise<boolean> => {
        const mime = row.mime as MediaWire['mime']
        const sniffed = sniffImage(await store.readHead(key, MEDIA_LIMITS.headBytes))
        return (
          head.bytes >= 1 &&
          head.bytes <= row.bytes &&
          head.contentType === mime &&
          sniffed !== null &&
          sniffed.format === (mime === 'image/webp' ? 'webp' : 'gif') &&
          sniffed.width === row.width &&
          sniffed.height === row.height &&
          checkUpload({ kind: row.kind as MediaWire['kind'], mime, bytes: head.bytes, width: sniffed.width, height: sniffed.height }) === null
        )
      }

      type Outcome = { done: MediaWire } | { refused: string } | { notArrived: true }
      const outcome = await db
        .transaction(async (tx): Promise<Outcome> => {
          await tx.execute(sql`SET LOCAL lock_timeout = '3s'`) // ends with the transaction, so it is safe behind a pooler
          const [row] = await tx.select().from(media).where(eq(media.id, id)).for('update')
          if (!row || row.ownerId !== me.userId) throw new DataError('not_found', 'Image not found')
          if (row.status === 'ready') return { done: wire(row) }

          /** Deletes the row (the objects go after the commit). */
          const refuse = async (message: string): Promise<Outcome> => {
            await tx.delete(media).where(eq(media.id, id))
            return { refused: message }
          }
          const markReady = async (bytes: number): Promise<Outcome> => {
            const [ready] = await tx
              .update(media)
              .set({ status: 'ready', bytes, thumbCheckedAt: now() })
              .where(eq(media.id, id))
              .returning()
            return { done: wire(ready ?? row) }
          }

          const head = await store.head(staging)
          if (!head) {
            // A copy that worked and a row update that did not: what is in `media/<id>` is checked again, never trusted.
            const copied = await store.head(final)
            if (!copied) return { notArrived: true }
            return (await matches(row, final, copied)) ? markReady(copied.bytes) : refuse('This file is not a valid image and was refused.')
          }
          if (!(await matches(row, staging, head))) return refuse('This file is not a valid image and was refused.')
          // Only the object that was checked is copied: a changed ETag (the POST was used again) or a vanished object is a refusal.
          if (!(await store.copyIfMatch(staging, final, head.etag))) return refuse('The file changed while it was being checked and was refused.')
          await deleteObjects(store, [staging])
          return markReady(head.bytes)
        })
        .catch((error: unknown) => {
          // Another `complete` of this image holds the row for longer than 3 s: not an error of the image, try again.
          if (isLockTimeout(error)) throw new DataError('conflict', 'This image is being checked right now. Try again in a moment.')
          throw error
        })

      if ('done' in outcome) return outcome.done
      if ('refused' in outcome) {
        // The row is gone; its objects go now, the thumbnail too (the Lambda may have written one).
        await deleteObjects(store, [staging, final, thumbKey(id)])
        throw invalidMedia(outcome.refused)
      }
      throw invalidMedia('The image has not arrived yet. Try again in a moment.')
    },

    /**
     * The bucket key a reader is sent to. Attached images (post images, avatars) are for every member; ready but
     * unattached ones only for their owner; anything else, a pending row included, is `not_found`. A chat image (kind `message`)
     * is read only by someone whose membership periods in the message's conversation cover the message's `createdAt`
     * (`visibleToSql`, the rule behind every message read; RC-spec §4), whatever its owner; before it is sent, only by its owner.
     * `thumb` asks for the thumbnail: the state
     * machine looks for it (once a minute per id, from 10 s after the upload) and falls back to the original.
     */
    async readKey(me: SessionUser, id: string, variant?: 'thumb'): Promise<string> {
      if (!blobs) throw new DataError('not_found', 'Image not found')
      const [row] = await db.select().from(media).where(eq(media.id, id))
      if (!row) throw new DataError('not_found', 'Image not found')
      // A pending row has no `media/<id>` yet (the upload sits at the staging key, which is never served): nobody can read it.
      if (row.status !== 'ready') throw new DataError('not_found', 'Image not found')
      if (row.kind === 'message') {
        // Chat images (RC-spec §4): not "every member" like a post image, but those who were in the conversation when the message
        // was sent. Not yet sent (no `attached_at`): the owner only. Attached to no message (or to one the reader cannot see):
        // nobody, so a gap in a person's membership never leaks an image.
        if (row.attachedAt === null) {
          if (row.ownerId !== me.userId) throw new DataError('not_found', 'Image not found')
        } else {
          const [seen] = await db
            .select({ id: messages.id })
            .from(messageImages)
            .innerJoin(messages, eq(messages.id, messageImages.messageId))
            .where(and(eq(messageImages.mediaId, id), isNull(messages.deletedAt), visibleToSql(me.userId)))
          if (!seen) throw new DataError('not_found', 'Image not found')
        }
      } else if (row.ownerId !== me.userId && row.attachedAt === null) throw new DataError('not_found', 'Image not found')
      if (variant !== 'thumb') return mediaKey(id)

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
      if (gone.length === 0) {
        // Something changed the row between the read and the delete (or while the delete waited for a lock): look again.
        const [current] = await db.select({ id: media.id }).from(media).where(eq(media.id, id))
        if (!current) throw new DataError('not_found', 'Image not found')
        throw new DataError('conflict', 'This image is in use. Remove it from its post first.')
      }
      lastThumbLook.delete(id)
      await deleteObjects(blobs, [uploadKey(id), mediaKey(id), thumbKey(id)])
    },
  }
}
