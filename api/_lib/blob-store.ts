// Where image bytes live (IM-spec Constraints). Server-only. Routes use this interface; `S3BlobStore` (s3.ts) is the
// production store, `MemoryBlobStore` (IM.6) stands in for it in route tests and `DbBlobStore` (IM.24) is the second store.
import type { MediaMime } from '../../shared/rules/media.ts'
import { ConfigError, type ServerEnv } from './env.ts'
import { createDb, type Db } from '../_db/client.ts'
import { DbBlobStore } from './db-blob-store.ts'
import { S3BlobStore } from './s3.ts'

import type { BlobState } from './blob-signing.ts'
export { signingWindow } from './blob-signing.ts'
export type { BlobState } from './blob-signing.ts'

export interface BlobStore {
  /**
   * A presigned POST for one new object, at the staging key `uploads/<id>` (and nowhere else). The storage server enforces
   * the type, the size range and the `unattached` tag. The browser may POST again with the same form until it expires, so
   * nothing under `uploads/` is trusted: `copyIfMatch` moves a checked object to `media/<id>`.
   */
  presignUpload(i: { key: string; mime: MediaMime; maxBytes: number }): Promise<{ url: string; fields: Record<string, string> }>
  /** A signed GET URL, stable for a week (see `signingWindow`). Pure computation, no network call. */
  signedGetUrl(key: string, now: Date): Promise<string>
  /** Size, type and ETag (the exact value the store reports, quotes included) of an object, or `null` when it does not exist. The ETag changes when the bytes do. */
  head(key: string): Promise<{ bytes: number; contentType: string; etag: string } | null>
  /**
   * Copies `from` to `to` only if `from` still has this ETag (S3 `CopySourceIfMatch`), keeping its tags, type and cache header.
   * `true` when copied; `false` when the ETag changed or `from` does not exist (nothing is written).
   */
  copyIfMatch(from: string, to: string, etag: string): Promise<boolean>
  /** The first `n` bytes of an object (fewer for a short one, none for a missing one). */
  readHead(key: string, n: number): Promise<Uint8Array>
  /**
   * Sets the `state` tag of each object. A missing key is ignored. ORDER RULE: every original (`media/…`) is tagged, and
   * that is awaited, before any thumbnail (`thumbs/…`), whatever the order of `keys`. The thumbnail Lambda copies the
   * original's tag onto a thumbnail it writes, and it may write one just after this call skipped it as missing; tagging
   * the original first means the Lambda's re-read of the original sees the new state, or this call tags the thumbnail
   * once it exists. Implementations must keep the rule.
   */
  setStateTag(keys: string[], state: BlobState): Promise<void>
  /** Deletes the objects. A missing key is ignored. */
  delete(keys: string[]): Promise<void>
  /** One page of the objects under `media/`, `thumbs/` or the staging prefix `uploads/`. `next` is the cursor of the next page. */
  list(prefix: 'media/' | 'thumbs/' | 'uploads/', cursor?: string): Promise<{ items: { key: string; bytes: number }[]; next?: string }>
  /** The whole object (export and seed), or `null` when it does not exist. */
  read(key: string): Promise<{ body: Uint8Array; contentType: string } | null>
  /** Writes an object directly (seed and export; uploads go through `presignUpload`). */
  put(key: string, body: Uint8Array, contentType: string, state: BlobState): Promise<void>
}

/** Connections of the store's own pool. Small: only the store's few short statements use it. */
const STORE_POOL_SIZE = 3

/**
 * The store's own pool, opened on first use (building the store, and booting the server, touches no pool). It is never the
 * app pool: `complete` and the attach calls hold a transaction connection while they call the store, so a store that took
 * its connection from the same pool would wait for itself once enough requests ran at the same time.
 */
function ownPool(databaseUrl: string): () => Db {
  let db: Db | undefined
  return () => (db ??= createDb(databaseUrl, { max: STORE_POOL_SIZE }).db)
}

/** The store the server runs on: S3 (default) or, with `BLOB_STORE=db`, the Neon store of IM.24. */
export function createBlobStore(env: ServerEnv): BlobStore {
  if (env.blobStore === 'db') return new DbBlobStore({ db: ownPool(env.databaseUrl), secret: env.authSecret })
  if (!env.s3) throw new ConfigError('S3 is not configured: AWS_REGION, S3_BUCKET, AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY are not set')
  const { region, bucket, accessKeyId, secretAccessKey } = env.s3
  return new S3BlobStore({ region, bucket, credentials: { accessKeyId, secretAccessKey } })
}

/** The origin the browser POSTs uploads to, for the CSP `connect-src` (RD.3). `undefined` when no S3 bucket is in use. */
export function blobBrowserOrigin(env: ServerEnv): string | undefined {
  if (env.blobStore !== 's3' || !env.s3) return undefined
  return `https://${env.s3.bucket}.s3.${env.s3.region}.amazonaws.com`
}
