// The BlobStore contract (IM.6; IM-spec Constraints): one suite that pins what every store must do. It runs for
// `MemoryBlobStore` (api/_test/memory-blob-store.test.ts, `server` project, offline) and for `S3BlobStore` on the -test
// bucket (api/_lib/s3.s3.test.ts, `s3` project). Not a test file itself (no `.test.ts` suffix); the caller passes a harness.
//
// Never put a signed URL, a POST field or a credential in an assertion message (the live run prints messages): compare
// with `===` and `toBe(true)`, and label cases with fixed words only.
import { describe, expect, it } from 'vitest'
import { MEDIA_CACHE_CONTROL, mediaKey, thumbKey, uploadKey } from '../../shared/rules/media.ts'
import type { BlobState, BlobStore } from './blob-store.ts'

type Target = { url: string; fields: Record<string, string> }

export interface BlobStoreHarness {
  /** A store whose `list` pages hold 2 keys, so a few objects make several pages. */
  store: BlobStore
  /** What the browser does with a presigned POST. `overrides` replace a field (`null` removes it). Only the status is read. */
  post(target: Target, body: Uint8Array, overrides?: Record<string, string | null>): Promise<{ status: number }>
  /** The `state` tag of an object that exists (the contract never asks about a missing one). */
  stateOf(key: string): Promise<BlobState | undefined>
  /** The stored Cache-Control of an object. */
  cacheControlOf(key: string): Promise<string | undefined>
  /** The `key` form field as the storage server sees it (a store with a key prefix adds it). */
  fullKey(key: string): string
  /**
   * The keys `setStateTag` tried, in order (a missing key included), for a store that can record them. Only the memory store
   * can; the live S3 run leaves it out and the order test is skipped there (the code path is the same two awaited phases).
   */
  tagAttempts?(): string[]
}

/** The multipart form of a presigned POST, the way a browser builds it: the policy fields, then the file last. */
export function buildUploadForm(target: Target, body: Uint8Array, overrides: Record<string, string | null> = {}): FormData {
  const form = new FormData()
  for (const [name, value] of Object.entries({ ...target.fields, ...overrides })) if (value !== null) form.append(name, value)
  form.append('file', new Blob([new Uint8Array(body)]))
  return form
}

const bytes = (n: number) => new Uint8Array(n).fill(7)

/**
 * Registers the contract tests. `makeHarness` runs once, while the suite is collected. The tests share one store, so every
 * case uses ids of its own and tolerates other objects in the store.
 */
export function describeBlobStoreContract(name: string, makeHarness: () => BlobStoreHarness): void {
  describe(`${name}: BlobStore contract`, () => {
    const h = makeHarness()
    const { store } = h

    it('presigns an upload and accepts a 10-byte POST that head() then reports, tagged unattached with the cache header', async () => {
      const key = uploadKey('up-ok')
      const target = await store.presignUpload({ key, mime: 'image/webp', maxBytes: 10 })
      expect((await h.post(target, bytes(10))).status).toBe(204)
      expect(await store.head(key)).toEqual({ bytes: 10, contentType: 'image/webp', etag: expect.stringMatching(/^"?[0-9a-f]{32,64}"?$/) })
      expect(await h.stateOf(key)).toBe('unattached')
      expect(await h.cacheControlOf(key)).toBe(MEDIA_CACHE_CONTROL)
      expect(await store.read(key)).toEqual({ body: bytes(10), contentType: 'image/webp' })
    })

    it('accepts a 1-byte POST and a POST of exactly maxBytes (the range is [1, maxBytes])', async () => {
      const key = uploadKey('up-edge')
      const target = await store.presignUpload({ key, mime: 'image/gif', maxBytes: 10 })
      expect((await h.post(target, bytes(1))).status).toBe(204)
      expect((await h.post(target, bytes(10))).status).toBe(204)
      expect(await store.head(key)).toMatchObject({ bytes: 10, contentType: 'image/gif' })
    })

    it('refuses maxBytes + 1, an empty file, another Content-Type, a missing or changed tagging field and another key, and leaves no object', async () => {
      const key = uploadKey('up-bad')
      const target = await store.presignUpload({ key, mime: 'image/webp', maxBytes: 10 })
      for (const [label, res] of [
        ['too big', await h.post(target, bytes(11))],
        ['empty', await h.post(target, bytes(0))],
        ['other type', await h.post(target, bytes(10), { 'Content-Type': 'image/png' })],
        ['no type', await h.post(target, bytes(10), { 'Content-Type': null })],
        ['no tagging', await h.post(target, bytes(10), { tagging: null })],
        ['attached tag', await h.post(target, bytes(10), { tagging: '<Tagging><TagSet><Tag><Key>state</Key><Value>attached</Value></Tag></TagSet></Tagging>' })],
        ['other key', await h.post(target, bytes(10), { key: h.fullKey(uploadKey('elsewhere')) })],
        ['no key', await h.post(target, bytes(10), { key: null })],
      ] as const) {
        expect(res.status, label).toBeGreaterThanOrEqual(400)
        expect(res.status, label).toBeLessThan(500)
      }
      expect(await store.head(key)).toBeNull()
      expect(await store.head(uploadKey('elsewhere'))).toBeNull()
    })

    it('presignUpload refuses a key that is not uploads/<id> (media/ and thumbs/ are never a browser target)', async () => {
      for (const key of ['uploads/', 'uploads/a/b', 'uploads/${filename}', 'media/x', 'thumbs/x', 'other/x', '../uploads/x', 'uploads/x y']) {
        await expect(store.presignUpload({ key, mime: 'image/webp', maxBytes: 10 }), key).rejects.toThrow()
      }
    })

    it('setStateTag changes the tag of each key and ignores a missing key', async () => {
      const a = mediaKey('tag-a')
      const b = thumbKey('tag-a')
      await store.put(a, bytes(10), 'image/webp', 'unattached')
      await store.put(b, bytes(10), 'image/webp', 'unattached')
      expect(await h.stateOf(a)).toBe('unattached')
      await store.setStateTag([a, b, mediaKey('tag-missing')], 'attached')
      expect(await h.stateOf(a)).toBe('attached')
      expect(await h.stateOf(b)).toBe('attached')
      expect(await store.head(mediaKey('tag-missing'))).toBeNull()
      await store.setStateTag([a], 'unattached')
      expect(await h.stateOf(a)).toBe('unattached')
      await store.setStateTag([], 'attached')
    })

    it('setStateTag tags every original before any thumbnail, whatever the order of the keys (the order rule)', async () => {
      if (!h.tagAttempts) return // only a store that records its calls can show the order
      const originals = [mediaKey('ord-a'), mediaKey('ord-b'), mediaKey('ord-c')]
      const thumbs = [thumbKey('ord-a'), thumbKey('ord-b'), thumbKey('ord-missing')]
      for (const key of [...originals, thumbKey('ord-a'), thumbKey('ord-b')]) await store.put(key, bytes(5), 'image/webp', 'unattached')
      const before = h.tagAttempts().length
      // Thumbnails first and mixed in on purpose; a thumbnail that does not exist yet is the Lambda's race.
      await store.setStateTag([thumbs[0]!, originals[0]!, thumbs[2]!, originals[1]!, thumbs[1]!, originals[2]!], 'attached')
      const tried = h.tagAttempts().slice(before)
      expect(tried).toHaveLength(6)
      expect(tried.slice(0, 3).sort()).toEqual([...originals].sort())
      expect(tried.slice(3).sort()).toEqual([...thumbs].sort())
      for (const key of [...originals, thumbs[0]!, thumbs[1]!]) expect(await h.stateOf(key)).toBe('attached')
    })

    it('head reports an ETag that changes with the bytes and not with a read', async () => {
      const key = mediaKey('etag')
      await store.put(key, bytes(10), 'image/webp', 'attached')
      const first = (await store.head(key))!.etag
      expect(first.length).toBeGreaterThan(0)
      await store.read(key)
      expect((await store.head(key))!.etag === first).toBe(true)
      await store.put(key, new Uint8Array(10).fill(8), 'image/webp', 'attached')
      expect((await store.head(key))!.etag === first).toBe(false)
    })

    it('copyIfMatch copies body, type, cache header and tag when the ETag matches, and keeps the source', async () => {
      const from = uploadKey('cp-ok')
      const to = mediaKey('cp-ok')
      const target = await store.presignUpload({ key: from, mime: 'image/webp', maxBytes: 20 })
      expect((await h.post(target, bytes(12))).status).toBe(204)
      const etag = (await store.head(from))!.etag
      expect(await store.copyIfMatch(from, to, etag)).toBe(true)
      expect(await store.read(to)).toEqual({ body: bytes(12), contentType: 'image/webp' })
      expect(await h.cacheControlOf(to)).toBe(MEDIA_CACHE_CONTROL)
      expect(await h.stateOf(to)).toBe('unattached')
      expect(await store.head(from)).not.toBeNull()
      expect((await store.head(to))!.etag === etag).toBe(true)
    })

    it('copyIfMatch refuses, writing nothing, when the source was POSTed again with other bytes, changed ETag or is missing', async () => {
      const from = uploadKey('cp-race')
      const to = mediaKey('cp-race')
      const target = await store.presignUpload({ key: from, mime: 'image/webp', maxBytes: 20 })
      expect((await h.post(target, bytes(12))).status).toBe(204)
      const etag = (await store.head(from))!.etag
      // The same presigned form is used again between head and copy.
      expect((await h.post(target, new Uint8Array(12).fill(9))).status).toBe(204)
      expect((await store.head(from))!.etag === etag).toBe(false)
      expect(await store.copyIfMatch(from, to, etag)).toBe(false)
      expect(await store.head(to)).toBeNull()
      // A wrong or empty ETag, and a missing source.
      expect(await store.copyIfMatch(from, to, '"00000000000000000000000000000000"')).toBe(false)
      expect(await store.copyIfMatch(from, to, '')).toBe(false)
      expect(await store.copyIfMatch(uploadKey('cp-none'), mediaKey('cp-none'), etag)).toBe(false)
      expect(await store.head(mediaKey('cp-none'))).toBeNull()
      expect(await store.head(to)).toBeNull()
    })

    it('a POST to the staging key after the copy leaves the copy alone', async () => {
      const from = uploadKey('cp-after')
      const to = mediaKey('cp-after')
      const target = await store.presignUpload({ key: from, mime: 'image/webp', maxBytes: 20 })
      expect((await h.post(target, bytes(12))).status).toBe(204)
      expect(await store.copyIfMatch(from, to, (await store.head(from))!.etag)).toBe(true)
      expect((await h.post(target, new Uint8Array(15).fill(9))).status).toBe(204)
      expect(await store.read(to)).toEqual({ body: bytes(12), contentType: 'image/webp' })
    })

    it('put, read, readHead and head round-trip an object, and a missing one is null or empty', async () => {
      const key = mediaKey('rw')
      const body = Uint8Array.from({ length: 100 }, (_, i) => i)
      await store.put(key, body, 'image/gif', 'attached')
      expect(await store.head(key)).toMatchObject({ bytes: 100, contentType: 'image/gif' })
      expect(await h.stateOf(key)).toBe('attached')
      expect(await h.cacheControlOf(key)).toBe(MEDIA_CACHE_CONTROL)
      expect(await store.read(key)).toEqual({ body, contentType: 'image/gif' })
      expect(await store.readHead(key, 64)).toEqual(body.slice(0, 64))
      expect(await store.readHead(key, 1000)).toEqual(body)
      expect(await store.readHead(key, 0)).toEqual(new Uint8Array(0))
      expect(await store.head(mediaKey('nope'))).toBeNull()
      expect(await store.read(mediaKey('nope'))).toBeNull()
      expect(await store.readHead(mediaKey('nope'), 64)).toEqual(new Uint8Array(0))
    })

    it('delete removes the objects and ignores a missing key', async () => {
      const keys = [mediaKey('del-a'), mediaKey('del-b')]
      for (const key of keys) await store.put(key, bytes(10), 'image/webp', 'attached')
      await store.delete([...keys, mediaKey('del-missing')])
      for (const key of keys) expect(await store.head(key)).toBeNull()
      await store.delete([])
    })

    it('list pages with the cursor, one prefix at a time', async () => {
      const ids = ['l1', 'l2', 'l3', 'l4', 'l5']
      for (const id of ids) await store.put(mediaKey(id), bytes(3), 'image/webp', 'attached')
      await store.put(thumbKey('l1'), bytes(4), 'image/webp', 'attached')
      const seen: { key: string; bytes: number }[] = []
      let pages = 0
      for (let cursor: string | undefined; ; ) {
        const page = await store.list('media/', cursor)
        expect(page.items.length).toBeLessThanOrEqual(2)
        seen.push(...page.items)
        pages += 1
        cursor = page.next
        if (!cursor) break
      }
      const mine = seen.filter((i) => ids.some((id) => i.key === mediaKey(id)))
      expect(mine.map((i) => i.key).sort()).toEqual(ids.map(mediaKey).sort())
      expect(mine.every((i) => i.bytes === 3)).toBe(true)
      expect(seen.every((i) => i.key.startsWith('media/'))).toBe(true)
      expect(new Set(seen.map((i) => i.key)).size).toBe(seen.length)
      expect(pages).toBeGreaterThanOrEqual(3)
      // One prefix at a time: thumbs/ lists only thumbnails (earlier tests left their own there too).
      const thumbs = (await store.list('thumbs/')).items
      expect(thumbs.every((i) => i.key.startsWith('thumbs/'))).toBe(true)
      expect(thumbs.filter((i) => i.key === thumbKey('l1'))).toEqual([{ key: thumbKey('l1'), bytes: 4 }])
    })

    it('signedGetUrl is the same all week, changes with the key and the week, and needs no object', async () => {
      const key = mediaKey('url')
      // Wednesday 2026-12-09 12:00 UTC; the week runs Monday 12-07 to Monday 12-14.
      const wed = new Date('2026-12-09T12:00:00Z')
      const url = await store.signedGetUrl(key, wed)
      expect((await store.signedGetUrl(key, new Date('2026-12-07T00:00:00Z'))) === url).toBe(true)
      expect((await store.signedGetUrl(key, new Date('2026-12-13T12:00:00Z'))) === url).toBe(true)
      expect((await store.signedGetUrl(key, new Date('2026-12-16T12:00:00Z'))) === url).toBe(false)
      expect((await store.signedGetUrl(mediaKey('url-other'), wed)) === url).toBe(false)
      expect(url.includes(key)).toBe(true)
    })
  })
}
