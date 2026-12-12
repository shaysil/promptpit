// `S3BlobStore`: the BlobStore on a private AWS S3 bucket (IM-spec Constraints, "Upload", "Reading"). Server-only.
// Only `*.s3.test.ts` call AWS in tests (free-tier rule); everything else uses `MemoryBlobStore`.
import {
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  PutObjectTaggingCommand,
  S3Client,
} from '@aws-sdk/client-s3'
import { createPresignedPost } from '@aws-sdk/s3-presigned-post'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { ConfigError } from './env.ts'
import { MEDIA_CACHE_CONTROL, MEDIA_LIMITS, type MediaMime } from '../../shared/rules/media.ts'
import { signingWindow, type BlobState, type BlobStore } from './blob-store.ts'

export interface S3BlobStoreOptions {
  region: string
  bucket: string
  credentials: { accessKeyId: string; secretAccessKey: string }
  /** Put in front of every key (`test/<runId>/` in the `s3` test project, so a run owns a corner of the bucket). Default none. */
  keyPrefix?: string
  /** Keys per `list` page. Default 1000, the S3 maximum. */
  pageSize?: number
}

const DELETE_BATCH = 1000
const TAG_PARALLEL = 10

/** The `tagging` form field of a presigned POST (and the XML body S3 expects). */
export const stateTaggingXml = (state: BlobState): string =>
  `<Tagging><TagSet><Tag><Key>state</Key><Value>${state}</Value></Tag></TagSet></Tagging>`

/**
 * The object does not exist. By error name only: a bare 404 can also be `NoSuchBucket`, and a 403 (no permission, or no
 * `s3:ListBucket` so S3 hides a missing key) is never "missing". Both must throw.
 */
const isMissing = (e: unknown): boolean => {
  const name = (e as { name?: string }).name
  return name === 'NoSuchKey' || name === 'NotFound'
}

/** The keys this store writes: `media/<id>` or `thumbs/<id>`. No `${filename}` template, no `starts-with` room. */
export const UPLOAD_KEY = /^(media|thumbs)\/[A-Za-z0-9-]+$/

export class S3BlobStore implements BlobStore {
  private readonly client: S3Client
  private readonly bucket: string
  private readonly prefix: string
  private readonly pageSize: number

  constructor(o: S3BlobStoreOptions) {
    // A test never writes to the dev or production bucket (also checked by api/_test/guard.ts).
    if (process.env.VITEST && !o.bucket.endsWith('-test')) throw new ConfigError('S3_BUCKET must be a -test bucket under tests')
    this.client = new S3Client({ region: o.region, credentials: o.credentials })
    this.bucket = o.bucket
    this.prefix = o.keyPrefix ?? ''
    this.pageSize = o.pageSize ?? 1000
  }

  async presignUpload(i: { key: string; mime: MediaMime; maxBytes: number }): Promise<{ url: string; fields: Record<string, string> }> {
    if (!UPLOAD_KEY.test(i.key)) throw new Error('presignUpload: the key must look like media/<id>')
    const tagging = stateTaggingXml('unattached')
    return createPresignedPost(this.client, {
      Bucket: this.bucket,
      Key: this.prefix + i.key,
      Expires: MEDIA_LIMITS.uploadTtlSec,
      Fields: { 'Content-Type': i.mime, 'Cache-Control': MEDIA_CACHE_CONTROL, tagging },
      Conditions: [
        ['content-length-range', 1, i.maxBytes],
        { 'Content-Type': i.mime },
        { 'Cache-Control': MEDIA_CACHE_CONTROL },
        { tagging },
      ],
    })
  }

  signedGetUrl(key: string, now: Date): Promise<string> {
    const { signingDate, expiresIn } = signingWindow(now)
    return getSignedUrl(this.client, new GetObjectCommand({ Bucket: this.bucket, Key: this.prefix + key }), { expiresIn, signingDate })
  }

  async head(key: string): Promise<{ bytes: number; contentType: string } | null> {
    try {
      const out = await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: this.prefix + key }))
      return { bytes: out.ContentLength ?? 0, contentType: out.ContentType ?? '' }
    } catch (e) {
      if (isMissing(e)) return null
      throw e
    }
  }

  async readHead(key: string, n: number): Promise<Uint8Array> {
    if (n < 1) return new Uint8Array(0)
    try {
      const out = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: this.prefix + key, Range: `bytes=0-${n - 1}` }))
      return (await out.Body?.transformToByteArray()) ?? new Uint8Array(0)
    } catch (e) {
      // 416: the object is empty, so the range starts past its end.
      if (isMissing(e) || (e as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 416) return new Uint8Array(0)
      throw e
    }
  }

  async setStateTag(keys: string[], state: BlobState): Promise<void> {
    for (let at = 0; at < keys.length; at += TAG_PARALLEL) {
      await Promise.all(
        keys.slice(at, at + TAG_PARALLEL).map(async (key) => {
          try {
            await this.client.send(
              new PutObjectTaggingCommand({ Bucket: this.bucket, Key: this.prefix + key, Tagging: { TagSet: [{ Key: 'state', Value: state }] } }),
            )
          } catch (e) {
            if (!isMissing(e)) throw e
          }
        }),
      )
    }
  }

  async delete(keys: string[]): Promise<void> {
    for (let at = 0; at < keys.length; at += DELETE_BATCH) {
      const out = await this.client.send(
        new DeleteObjectsCommand({
          Bucket: this.bucket,
          Delete: { Objects: keys.slice(at, at + DELETE_BATCH).map((key) => ({ Key: this.prefix + key })), Quiet: true },
        }),
      )
      if (out.Errors?.length) throw new Error(`S3 could not delete ${out.Errors.length} object(s): ${out.Errors[0]?.Code ?? 'unknown'}`)
    }
  }

  async list(prefix: 'media/' | 'thumbs/', cursor?: string): Promise<{ items: { key: string; bytes: number }[]; next?: string }> {
    const out = await this.client.send(
      new ListObjectsV2Command({ Bucket: this.bucket, Prefix: this.prefix + prefix, MaxKeys: this.pageSize, ContinuationToken: cursor }),
    )
    const items = (out.Contents ?? []).flatMap((o) =>
      o.Key === undefined ? [] : [{ key: o.Key.slice(this.prefix.length), bytes: o.Size ?? 0 }],
    )
    return out.IsTruncated && out.NextContinuationToken ? { items, next: out.NextContinuationToken } : { items }
  }

  async read(key: string): Promise<{ body: Uint8Array; contentType: string } | null> {
    try {
      const out = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: this.prefix + key }))
      return { body: (await out.Body?.transformToByteArray()) ?? new Uint8Array(0), contentType: out.ContentType ?? '' }
    } catch (e) {
      if (isMissing(e)) return null
      throw e
    }
  }

  async put(key: string, body: Uint8Array, contentType: string, state: BlobState): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: this.prefix + key,
        Body: body,
        ContentType: contentType,
        CacheControl: MEDIA_CACHE_CONTROL,
        Tagging: `state=${state}`,
      }),
    )
  }
}
