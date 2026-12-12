// Where image bytes live (IM-spec Constraints). Server-only. Routes use this interface; `S3BlobStore` (s3.ts) is the
// production store, `MemoryBlobStore` (IM.6) stands in for it in route tests and `DbBlobStore` (IM.24) is the second store.
import type { MediaMime } from '../../shared/rules/media.ts'
import { ConfigError, type ServerEnv } from './env.ts'
import { S3BlobStore } from './s3.ts'

export type BlobState = 'attached' | 'unattached'

export interface BlobStore {
  /** A presigned POST for one new object. The storage server enforces the type, the size range and the `unattached` tag. */
  presignUpload(i: { key: string; mime: MediaMime; maxBytes: number }): Promise<{ url: string; fields: Record<string, string> }>
  /** A signed GET URL, stable for a week (see `signingWindow`). Pure computation, no network call. */
  signedGetUrl(key: string, now: Date): Promise<string>
  /** Size and type of an object, or `null` when it does not exist. */
  head(key: string): Promise<{ bytes: number; contentType: string } | null>
  /** The first `n` bytes of an object (fewer for a short one, none for a missing one). */
  readHead(key: string, n: number): Promise<Uint8Array>
  /** Sets the `state` tag of each object. A missing key is ignored. */
  setStateTag(keys: string[], state: BlobState): Promise<void>
  /** Deletes the objects. A missing key is ignored. */
  delete(keys: string[]): Promise<void>
  /** One page of the objects under `media/` or `thumbs/`. `next` is the cursor of the next page. */
  list(prefix: 'media/' | 'thumbs/', cursor?: string): Promise<{ items: { key: string; bytes: number }[]; next?: string }>
  /** The whole object (export and seed), or `null` when it does not exist. */
  read(key: string): Promise<{ body: Uint8Array; contentType: string } | null>
  /** Writes an object directly (seed and export; uploads go through `presignUpload`). */
  put(key: string, body: Uint8Array, contentType: string, state: BlobState): Promise<void>
}

const HOUR_SEC = 3600
const WEEK_SEC = 7 * 24 * HOUR_SEC
const DAY_MS = 24 * HOUR_SEC * 1000

/**
 * The signing date and lifetime of a signed GET URL. Signing with a fixed date makes the same image give the same URL
 * all week, so the browser cache works (free-tier rule). The date is 00:00 UTC on Monday of the current week and the URL
 * lasts 604,800 s (the SigV4 maximum), so it ends exactly when the week ends. With less than an hour of the week left
 * the date is `now` floored to the hour instead (never later than `now`), so a URL never has less than an hour to live.
 */
export function signingWindow(now: Date): { signingDate: Date; expiresIn: number } {
  const t = now.getTime()
  const day = Math.floor(t / DAY_MS) * DAY_MS
  const sinceMonday = (new Date(day).getUTCDay() + 6) % 7 // Monday = 0
  const monday = day - sinceMonday * DAY_MS
  const remainingSec = (monday + WEEK_SEC * 1000 - t) / 1000
  if (remainingSec >= HOUR_SEC) return { signingDate: new Date(monday), expiresIn: WEEK_SEC }
  return { signingDate: new Date(Math.floor(t / (HOUR_SEC * 1000)) * HOUR_SEC * 1000), expiresIn: WEEK_SEC }
}

/** The store the server runs on: S3 (default) or, with `BLOB_STORE=db`, the Neon store of IM.24. */
export function createBlobStore(env: ServerEnv): BlobStore {
  if (env.blobStore === 'db') throw new ConfigError('BLOB_STORE=db is not available yet')
  if (!env.s3) throw new ConfigError('S3 is not configured: AWS_REGION, S3_BUCKET, AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY are not set')
  const { region, bucket, accessKeyId, secretAccessKey } = env.s3
  return new S3BlobStore({ region, bucket, credentials: { accessKeyId, secretAccessKey } })
}

/** The origin the browser POSTs uploads to, for the CSP `connect-src` (RD.3). `undefined` when no S3 bucket is in use. */
export function blobBrowserOrigin(env: ServerEnv): string | undefined {
  if (env.blobStore !== 's3' || !env.s3) return undefined
  return `https://${env.s3.bucket}.s3.${env.s3.region}.amazonaws.com`
}
