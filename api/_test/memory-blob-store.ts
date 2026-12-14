// `MemoryBlobStore`: the BlobStore of route tests (IM.6; IM-spec Constraints). No network, no AWS. It applies the same
// rules as S3BlobStore and the presigned-POST policy of `presignUpload`: size range [1, maxBytes], exact Content-Type,
// exact Cache-Control, the `state=unattached` tagging field and the exact key. Behaviour is pinned by the shared contract
// suite (api/_lib/blob-store.contract.ts), which also runs against S3BlobStore in the `s3` project.
import { createHash } from 'node:crypto'
import { MEDIA_CACHE_CONTROL, MEDIA_LIMITS, type MediaMime } from '../../shared/rules/media.ts'
import { signingWindow, type BlobState } from '../_lib/blob-signing.ts'
import type { BlobStore } from '../_lib/blob-store.ts'
import { stateTaggingXml, UPLOAD_KEY } from '../_lib/s3.ts'

export const MEMORY_BLOB_ORIGIN = 'https://memory.blob.test'
const UPLOAD_URL = `${MEMORY_BLOB_ORIGIN}/`

/** The ETag S3 gives a single-part object: the MD5 of the bytes, in quotes. A different body gives a different ETag. */
const etagOf = (body: Uint8Array): string => `"${createHash('md5').update(body).digest('hex')}"`

interface Stored {
  body: Uint8Array
  contentType: string
  state: BlobState
  cacheControl: string
}

interface Policy {
  key: string
  mime: MediaMime
  maxBytes: number
  /** ms since the epoch */
  expires: number
}

export interface MemoryBlobStoreOptions {
  /** Keys per `list` page. Default 1000, as in S3. */
  pageSize?: number
  /** The clock for the presigned-POST expiry. Default the real time. */
  now?: () => Date
}

const copy = (b: Uint8Array): Uint8Array => new Uint8Array(b)

export class MemoryBlobStore implements BlobStore {
  private readonly objects = new Map<string, Stored>()
  private readonly tagCalls: string[] = []
  private readonly pageSize: number
  private readonly now: () => Date

  constructor(o: MemoryBlobStoreOptions = {}) {
    this.pageSize = o.pageSize ?? 1000
    this.now = o.now ?? (() => new Date())
  }

  async presignUpload(i: { key: string; mime: MediaMime; maxBytes: number }): Promise<{ url: string; fields: Record<string, string> }> {
    if (!UPLOAD_KEY.test(i.key)) throw new Error('presignUpload: the key must look like uploads/<id>')
    const policy: Policy = { key: i.key, mime: i.mime, maxBytes: i.maxBytes, expires: this.now().getTime() + MEDIA_LIMITS.uploadTtlSec * 1000 }
    return {
      url: UPLOAD_URL,
      fields: {
        key: i.key,
        'Content-Type': i.mime,
        'Cache-Control': MEDIA_CACHE_CONTROL,
        tagging: stateTaggingXml('unattached'),
        Policy: Buffer.from(JSON.stringify(policy)).toString('base64'),
      },
    }
  }

  /**
   * Test helper: what the browser's POST to S3 does. The policy fields and the `file` part come from `form`; the answer
   * is 204 and the object is stored, or 400/403 and nothing is stored (as S3 answers a broken condition).
   */
  async post(url: string, form: FormData): Promise<Response> {
    if (url !== UPLOAD_URL) return new Response('no such bucket', { status: 404 })
    const field = (name: string): string | null => {
      const v = form.get(name)
      return typeof v === 'string' ? v : null
    }
    const file = form.get('file')
    if (!(file instanceof Blob)) return new Response('no file', { status: 400 })
    let policy: Policy
    try {
      policy = JSON.parse(Buffer.from(field('Policy') ?? '', 'base64').toString('utf8')) as Policy
    } catch {
      return new Response('invalid policy', { status: 403 })
    }
    if (this.now().getTime() > policy.expires) return new Response('policy expired', { status: 403 })
    if (
      field('key') !== policy.key ||
      field('Content-Type') !== policy.mime ||
      field('Cache-Control') !== MEDIA_CACHE_CONTROL ||
      field('tagging') !== stateTaggingXml('unattached')
    ) {
      return new Response('policy condition failed', { status: 403 })
    }
    if (file.size < 1) return new Response('entity too small', { status: 400 })
    if (file.size > policy.maxBytes) return new Response('entity too large', { status: 400 })
    const body = new Uint8Array(await file.arrayBuffer())
    this.objects.set(policy.key, { body, contentType: policy.mime, state: 'unattached', cacheControl: MEDIA_CACHE_CONTROL })
    return new Response(null, { status: 204 })
  }

  /** A fake signed URL that is stable for the signing window (a week), like the real one. */
  async signedGetUrl(key: string, now: Date): Promise<string> {
    const { signingDate, expiresIn } = signingWindow(now)
    return `${MEMORY_BLOB_ORIGIN}/${key}?X-Amz-Date=${signingDate.toISOString()}&X-Amz-Expires=${expiresIn}&X-Amz-Signature=memory`
  }

  async head(key: string): Promise<{ bytes: number; contentType: string; etag: string } | null> {
    const o = this.objects.get(key)
    return o ? { bytes: o.body.length, contentType: o.contentType, etag: etagOf(o.body) } : null
  }

  async copyIfMatch(from: string, to: string, etag: string): Promise<boolean> {
    const o = this.objects.get(from)
    if (!o || etagOf(o.body) !== etag) return false
    this.objects.set(to, { body: copy(o.body), contentType: o.contentType, state: o.state, cacheControl: o.cacheControl })
    return true
  }

  async readHead(key: string, n: number): Promise<Uint8Array> {
    const o = this.objects.get(key)
    if (!o || n < 1) return new Uint8Array(0)
    return copy(o.body.slice(0, n))
  }

  async setStateTag(keys: string[], state: BlobState): Promise<void> {
    // Originals before thumbnails (the order rule on `BlobStore.setStateTag`); each attempt is recorded, a missing key too.
    const isThumb = (key: string) => key.startsWith('thumbs/')
    for (const key of [...keys.filter((k) => !isThumb(k)), ...keys.filter(isThumb)]) {
      this.tagCalls.push(key)
      const o = this.objects.get(key)
      if (o) o.state = state
    }
  }

  async delete(keys: string[]): Promise<void> {
    for (const key of keys) this.objects.delete(key)
  }

  async list(prefix: 'media/' | 'thumbs/' | 'uploads/', cursor?: string): Promise<{ items: { key: string; bytes: number }[]; next?: string }> {
    const keys = [...this.objects.keys()].filter((k) => k.startsWith(prefix) && (cursor === undefined || k > cursor)).sort()
    const page = keys.slice(0, this.pageSize)
    const items = page.map((key) => ({ key, bytes: this.objects.get(key)!.body.length }))
    return keys.length > page.length ? { items, next: page[page.length - 1]! } : { items }
  }

  async read(key: string): Promise<{ body: Uint8Array; contentType: string } | null> {
    const o = this.objects.get(key)
    return o ? { body: copy(o.body), contentType: o.contentType } : null
  }

  async put(key: string, body: Uint8Array, contentType: string, state: BlobState): Promise<void> {
    this.objects.set(key, { body: copy(body), contentType, state, cacheControl: MEDIA_CACHE_CONTROL })
  }

  // ---- inspection for tests (S3 has no such method; the live test reads the tag set and header from AWS) ----

  /** The `state` tag of an object, or `undefined` when it does not exist. */
  stateOf(key: string): BlobState | undefined {
    return this.objects.get(key)?.state
  }

  /** The stored Cache-Control of an object, or `undefined` when it does not exist. */
  cacheControlOf(key: string): string | undefined {
    return this.objects.get(key)?.cacheControl
  }

  /** The keys `setStateTag` tried, in the order it tried them (missing ones included), over the life of the store. */
  tagAttempts(): string[] {
    return [...this.tagCalls]
  }

  /** Every stored key, sorted. */
  keys(): string[] {
    return [...this.objects.keys()].sort()
  }
}
