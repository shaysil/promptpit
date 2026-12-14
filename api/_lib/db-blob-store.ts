// `DbBlobStore`: the BlobStore on a Postgres `bytea` table (PLAN IM.24, IM-spec Constraints). The free-for-good second store:
// AWS S3's free tier ends after 6 months, Neon's 0.5 GB does not. Server-only.
//
// The shape follows S3, so the routes and the upload flow stay the same: `presignUpload` gives a URL and form fields, the browser
// POSTs them, and `signedGetUrl` gives a URL that is the same all week. Here the URLs point at this server
// (`/api/data/media/blob/<key>`, routes in api/_data/routes/media-blob.ts) and an HMAC stands in for the AWS signature. The HMAC
// key is derived from `BETTER_AUTH_SECRET`, so no new secret exists and a signature made here is useless anywhere else.
// The state tag is the `state` column; the 24 h sweep of unattached objects runs when an upload is presigned.
import { createHmac, timingSafeEqual } from 'node:crypto'
import { inArray, sql } from 'drizzle-orm'
import { MEDIA_CACHE_CONTROL, MEDIA_LIMITS, type MediaMime } from '../../shared/rules/media.ts'
import type { Db } from '../_db/client.ts'
import { mediaBlobs } from '../_db/schema.ts'
import { signingWindow, type BlobState, type BlobStore } from './blob-store.ts'
import { stateTaggingXml, UPLOAD_KEY } from './s3.ts'

/** Where the routes live, under `/api/data`. The key (`uploads/<id>`, `media/<id>`, `thumbs/<id>.webp`) follows it. */
export const BLOB_URL_PREFIX = '/api/data/media/blob/'

const IMAGE_MIMES: readonly string[] = ['image/webp', 'image/gif']
const SWEEP_AFTER = '24 hours'
const ROW_BATCH = 1000
const DERIVATION_LABEL = 'promptpit:db-blob-store:v1'

export interface DbBlobStoreOptions {
  /** A thunk like the route dependencies: building the store opens no pool (`getDb()` throws under Vitest). */
  db: () => Db
  /** `BETTER_AUTH_SECRET`. The signing key is derived from it; the secret itself is never used to sign. */
  secret: string
  /** The clock of signatures and expiries. Default the real time. */
  now?: () => Date
  /** Keys per `list` page. Default 1000, as in S3. */
  pageSize?: number
}

/** What the upload route answers. `message` never repeats a value from the request. */
export type UploadResult = { ok: true } | { ok: false; status: 400 | 403 | 413; message: string }
export type ServeResult = { ok: true; body: Uint8Array; contentType: string } | { ok: false; status: 403 | 404; message: string }

const b64url = (b: Buffer): string => b.toString('base64url')

/** Constant-time string compare (the length is not secret: a signature has one fixed length). */
function sameString(a: string, b: string): boolean {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

const bareEtag = (etag: string): string => etag.replace(/^"|"$/g, '')
const quoteEtag = (md5: string): string => `"${md5}"`

export class DbBlobStore implements BlobStore {
  private readonly db: () => Db
  private readonly signingKey: Buffer
  private readonly now: () => Date
  private readonly pageSize: number

  constructor(o: DbBlobStoreOptions) {
    this.db = o.db
    this.signingKey = createHmac('sha256', o.secret).update(DERIVATION_LABEL).digest()
    this.now = o.now ?? (() => new Date())
    this.pageSize = o.pageSize ?? 1000
  }

  // ---- signatures ----

  /** A signed URL and a signed upload form must never be exchangeable, so each message starts with its own word. */
  private sign(...parts: (string | number)[]): string {
    return b64url(createHmac('sha256', this.signingKey).update(parts.join('\n')).digest())
  }

  private uploadSignature(key: string, mime: string, maxBytes: number, expires: number): string {
    return this.sign('put', key, mime, maxBytes, expires)
  }

  private readSignature(key: string, expires: number): string {
    return this.sign('get', key, expires)
  }

  // ---- BlobStore ----

  async presignUpload(i: { key: string; mime: MediaMime; maxBytes: number }): Promise<{ url: string; fields: Record<string, string> }> {
    if (!UPLOAD_KEY.test(i.key)) throw new Error('presignUpload: the key must look like uploads/<id>')
    await this.sweep()
    const expires = Math.floor(this.now().getTime() / 1000) + MEDIA_LIMITS.uploadTtlSec
    return {
      url: BLOB_URL_PREFIX + i.key,
      fields: {
        key: i.key,
        'Content-Type': i.mime,
        'Cache-Control': MEDIA_CACHE_CONTROL,
        tagging: stateTaggingXml('unattached'),
        'X-Max-Bytes': String(i.maxBytes),
        'X-Expires': String(expires),
        'X-Signature': this.uploadSignature(i.key, i.mime, i.maxBytes, expires),
      },
    }
  }

  async signedGetUrl(key: string, now: Date): Promise<string> {
    const { signingDate, expiresIn } = signingWindow(now)
    const expires = Math.floor(signingDate.getTime() / 1000) + expiresIn
    return `${BLOB_URL_PREFIX}${key}?exp=${expires}&sig=${this.readSignature(key, expires)}`
  }

  async head(key: string): Promise<{ bytes: number; contentType: string; etag: string } | null> {
    const [row] = await this.db()
      .select({ bytes: sql<number>`octet_length(${mediaBlobs.body})`, contentType: mediaBlobs.contentType, md5: sql<string>`md5(${mediaBlobs.body})` })
      .from(mediaBlobs)
      .where(sql`${mediaBlobs.key} = ${key}`)
    return row ? { bytes: Number(row.bytes), contentType: row.contentType, etag: quoteEtag(row.md5) } : null
  }

  async copyIfMatch(from: string, to: string, etag: string): Promise<boolean> {
    const wanted = bareEtag(etag)
    if (wanted === '' || from === to) return false
    // One statement: the copy sees the source row as it was when the ETag matched, whatever a second upload does meanwhile.
    const result = await this.db().execute(sql`
      insert into media_blobs (key, body, content_type, state, created_at)
      select ${to}, body, content_type, state, now() from media_blobs where key = ${from} and md5(body) = ${wanted}
      on conflict (key) do update set body = excluded.body, content_type = excluded.content_type, state = excluded.state, created_at = excluded.created_at`)
    return (result.rowCount ?? 0) > 0
  }

  async readHead(key: string, n: number): Promise<Uint8Array> {
    if (n < 1) return new Uint8Array(0)
    const result = await this.db().execute<{ head: Buffer }>(sql`select substr(body, 1, ${Math.floor(n)}::integer) as head from media_blobs where key = ${key}`)
    const row = result.rows[0]
    return row ? new Uint8Array(row.head) : new Uint8Array(0)
  }

  async setStateTag(keys: string[], state: BlobState): Promise<void> {
    // Originals first, awaited, then thumbnails (the order rule on `BlobStore.setStateTag`). A missing key matches no row.
    const isThumb = (key: string) => key.startsWith('thumbs/')
    for (const phase of [keys.filter((k) => !isThumb(k)), keys.filter(isThumb)]) {
      for (let at = 0; at < phase.length; at += ROW_BATCH) {
        await this.db().update(mediaBlobs).set({ state }).where(inArray(mediaBlobs.key, phase.slice(at, at + ROW_BATCH)))
      }
    }
  }

  async delete(keys: string[]): Promise<void> {
    for (let at = 0; at < keys.length; at += ROW_BATCH) {
      await this.db().delete(mediaBlobs).where(inArray(mediaBlobs.key, keys.slice(at, at + ROW_BATCH)))
    }
  }

  async list(prefix: 'media/' | 'thumbs/' | 'uploads/', cursor?: string): Promise<{ items: { key: string; bytes: number }[]; next?: string }> {
    const rows = await this.db()
      .select({ key: mediaBlobs.key, bytes: sql<number>`octet_length(${mediaBlobs.body})` })
      .from(mediaBlobs)
      .where(cursor === undefined ? sql`starts_with(${mediaBlobs.key}, ${prefix})` : sql`starts_with(${mediaBlobs.key}, ${prefix}) and ${mediaBlobs.key} > ${cursor}`)
      .orderBy(mediaBlobs.key)
      .limit(this.pageSize + 1)
    const page = rows.slice(0, this.pageSize).map((r) => ({ key: r.key, bytes: Number(r.bytes) }))
    return rows.length > this.pageSize ? { items: page, next: page[page.length - 1]!.key } : { items: page }
  }

  async read(key: string): Promise<{ body: Uint8Array; contentType: string } | null> {
    const [row] = await this.db().select({ body: mediaBlobs.body, contentType: mediaBlobs.contentType }).from(mediaBlobs).where(sql`${mediaBlobs.key} = ${key}`)
    return row ? { body: new Uint8Array(row.body), contentType: row.contentType } : null
  }

  async put(key: string, body: Uint8Array, contentType: string, state: BlobState): Promise<void> {
    await this.store(key, body, contentType, state)
  }

  // ---- what the routes call ----

  /**
   * One browser POST to `/api/data/media/blob/<urlKey>`: the form of `presignUpload` plus the file. The order of the checks:
   * the form is complete (400), the type is an image type (400, so `image/svg+xml` is refused whatever its signature), the
   * signature covers key, type, size and expiry (403), the URL names the signed key (403), the fixed fields are the signed
   * ones (403), the expiry has not passed (403), then the file is at least 1 byte (400) and at most the signed size (413).
   */
  async receiveUpload(urlKey: string, form: FormData): Promise<UploadResult> {
    const field = (name: string): string | undefined => {
      const v = form.get(name)
      return typeof v === 'string' ? v : undefined
    }
    const file = form.get('file')
    const key = field('key')
    const mime = field('Content-Type')
    const maxText = field('X-Max-Bytes')
    const expText = field('X-Expires')
    const sig = field('X-Signature')
    const cache = field('Cache-Control')
    const tagging = field('tagging')
    if (!(file instanceof Blob) || key === undefined || mime === undefined || maxText === undefined || expText === undefined || sig === undefined || cache === undefined || tagging === undefined) {
      return { ok: false, status: 400, message: 'The upload form is incomplete' }
    }
    if (!IMAGE_MIMES.includes(mime)) return { ok: false, status: 400, message: 'This file type is not accepted' }
    const maxBytes = Number(maxText)
    const expires = Number(expText)
    if (!Number.isSafeInteger(maxBytes) || !Number.isSafeInteger(expires)) return { ok: false, status: 403, message: 'The upload form is not valid' }
    if (
      !sameString(sig, this.uploadSignature(key, mime, maxBytes, expires)) ||
      key !== urlKey ||
      !UPLOAD_KEY.test(key) ||
      cache !== MEDIA_CACHE_CONTROL ||
      tagging !== stateTaggingXml('unattached')
    ) {
      return { ok: false, status: 403, message: 'The upload form is not valid' }
    }
    if (this.now().getTime() > expires * 1000) return { ok: false, status: 403, message: 'The upload form has expired' }
    if (file.size < 1) return { ok: false, status: 400, message: 'The file is empty' }
    if (file.size > maxBytes) return { ok: false, status: 413, message: 'The file is too large' }
    await this.store(key, new Uint8Array(await file.arrayBuffer()), mime, 'unattached')
    return { ok: true }
  }

  /** One signed GET: the key from the URL with its `exp` and `sig` query values. A bad or expired signature is 403, a key with no object 404. */
  async serve(key: string, exp: string | null, sig: string | null): Promise<ServeResult> {
    const expires = exp !== null && /^\d{1,12}$/.test(exp) ? Number(exp) : undefined
    if (expires === undefined || sig === null || !sameString(sig, this.readSignature(key, expires)) || this.now().getTime() > expires * 1000) {
      return { ok: false, status: 403, message: 'This link is not valid or has expired' }
    }
    const found = await this.read(key)
    return found ? { ok: true, ...found } : { ok: false, status: 404, message: 'Image not found' }
  }

  // ---- internals ----

  private async store(key: string, body: Uint8Array, contentType: string, state: BlobState): Promise<void> {
    await this.db()
      .insert(mediaBlobs)
      .values({ key, body: Buffer.from(body), contentType, state })
      .onConflictDoUpdate({ target: mediaBlobs.key, set: { body: Buffer.from(body), contentType, state, createdAt: sql`now()` } })
  }

  /** The 24 h sweep: what is still `unattached` after a day was never attached (S3 does the same with a lifecycle rule). It must not stop an upload. */
  private async sweep(): Promise<void> {
    try {
      await this.db().execute(sql`delete from media_blobs where state = 'unattached' and created_at < now() - ${sql.raw(`interval '${SWEEP_AFTER}'`)}`)
    } catch (error) {
      console.error(`[api] blob sweep ${error instanceof Error ? error.name : typeof error}`)
    }
  }
}
