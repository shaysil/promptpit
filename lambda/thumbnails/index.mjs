// AWS Lambda entry: S3 ObjectCreated on `media/` -> `thumbs/<mediaId>.webp` (IM-spec, Thumbnail Lambda).
// The role (infra/s3/iam-lambda-policy.json) allows only GetObject and GetObjectTagging on media/*, and PutObject
// and PutObjectTagging on thumbs/*, so this file uses nothing else (no HeadObject, no ListBucket, no delete).
// A thumbnail written while the app tags the original is re-tagged after the Put (see `currentState`).
// It imports nothing from the app: the Cache-Control below is a copy of `MEDIA_CACHE_CONTROL` in
// shared/rules/media.ts, and thumbnail.test.ts checks that the two are equal.
import { GetObjectCommand, GetObjectTaggingCommand, PutObjectCommand, PutObjectTaggingCommand, S3Client } from '@aws-sdk/client-s3'
import { makeThumbnail } from './thumbnail.mjs'

const MEDIA_CACHE_CONTROL = 'private, max-age=31536000, immutable'
const MEDIA_PREFIX = 'media/'
const THUMB_PREFIX = 'thumbs/'

let defaultS3
/** The client is made on first use, in the function's own region (`AWS_REGION` is set by Lambda). */
const defaultClient = () => (defaultS3 ??= new S3Client({}))

/** The `state` tag of an object, or undefined when it has none. */
async function currentState(s3, Bucket, Key) {
  const { TagSet = [] } = await s3.send(new GetObjectTaggingCommand({ Bucket, Key }))
  return TagSet.find((tag) => tag.Key === 'state')?.Value
}

/** S3 event keys are URL-encoded form data: `+` is a space, `%xx` is a byte. */
const decodeKey = (key) => decodeURIComponent(key.replace(/\+/g, ' '))

/**
 * @param {{ Records?: { s3: { bucket: { name: string }, object: { key: string } } }[] }} event
 * @param {{ s3?: { send(command: unknown): Promise<any> } }} [deps] `s3` is replaced in tests
 * @returns {Promise<{ made: string[], skipped: string[] }>}
 */
export async function handler(event, deps = {}) {
  const s3 = deps.s3 ?? defaultClient()
  const made = []
  const skipped = []
  for (const record of event.Records ?? []) {
    const Bucket = record.s3.bucket.name
    const Key = decodeKey(record.s3.object.key)
    // Only originals: a key under `thumbs/` (our own output) or anywhere else never starts work, so it cannot loop.
    if (!Key.startsWith(MEDIA_PREFIX) || Key.length === MEDIA_PREFIX.length) {
      skipped.push(Key)
      continue
    }
    const thumbKey = `${THUMB_PREFIX}${Key.slice(MEDIA_PREFIX.length)}.webp`
    // A failed S3 call throws and fails the invocation, so S3 retries it. Writing the same key again is harmless.
    const object = await s3.send(new GetObjectCommand({ Bucket, Key }))
    const original = await object.Body.transformToByteArray()
    const state = await currentState(s3, Bucket, Key)
    // No `state` tag: the thumbnail gets none either, so the unattached-expiry lifecycle rule never deletes it.
    // `npm run media:orphans` finds such objects.
    if (!state) console.warn(`${Key} has no state tag: its thumbnail gets none, so lifecycle will not expire it`)

    let thumb
    try {
      thumb = await makeThumbnail(original, object.ContentType ?? '')
    } catch (error) {
      // Not a decodable image (the app deletes such an upload in `complete`). A retry would fail the same way.
      console.warn(`skipped ${Key}: ${error instanceof Error ? error.message : String(error)}`)
      skipped.push(Key)
      continue
    }
    await s3.send(
      new PutObjectCommand({
        Bucket,
        Key: thumbKey,
        Body: thumb.body,
        ContentType: 'image/webp',
        CacheControl: MEDIA_CACHE_CONTROL,
        // Same lifecycle state as the original: the unattached-expiry rule then deletes both together.
        ...(state ? { Tagging: `state=${encodeURIComponent(state)}` } : {}),
      }),
    )
    // The app may have tagged the original (unattached -> attached) while sharp worked. S3 skips tagging a key that
    // does not exist yet, so the new thumbnail would keep the old value and expire. Read again and copy a change.
    // (A change after this read is still possible but needs the app to act within milliseconds of the Put.)
    const latest = await currentState(s3, Bucket, Key)
    if (latest && latest !== state) {
      await s3.send(new PutObjectTaggingCommand({ Bucket, Key: thumbKey, Tagging: { TagSet: [{ Key: 'state', Value: latest }] } }))
    }
    made.push(thumbKey)
  }
  return { made, skipped }
}
