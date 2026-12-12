// The BlobStore contract (IM.6; IM-spec Constraints): one suite that pins what every store must do. It runs for
// `MemoryBlobStore` (api/_test/memory-blob-store.test.ts, `server` project, offline) and for `S3BlobStore` on the -test
// bucket (api/_lib/s3.s3.test.ts, `s3` project). Not a test file itself (no `.test.ts` suffix); the caller passes a harness.
//
// Never put a signed URL, a POST field or a credential in an assertion message (the live run prints messages): compare
// with `===` and `toBe(true)`, and label cases with fixed words only.
import { describe, expect, it } from 'vitest'
import { MEDIA_CACHE_CONTROL, mediaKey, thumbKey } from '../../shared/rules/media.ts'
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
      const key = mediaKey('up-ok')
      const target = await store.presignUpload({ key, mime: 'image/webp', maxBytes: 10 })
      expect((await h.post(target, bytes(10))).status).toBe(204)
      expect(await store.head(key)).toEqual({ bytes: 10, contentType: 'image/webp' })
      expect(await h.stateOf(key)).toBe('unattached')
      expect(await h.cacheControlOf(key)).toBe(MEDIA_CACHE_CONTROL)
      expect(await store.read(key)).toEqual({ body: bytes(10), contentType: 'image/webp' })
    })

    it('accepts a 1-byte POST and a POST of exactly maxBytes (the range is [1, maxBytes])', async () => {
      const key = mediaKey('up-edge')
      const target = await store.presignUpload({ key, mime: 'image/gif', maxBytes: 10 })
      expect((await h.post(target, bytes(1))).status).toBe(204)
      expect((await h.post(target, bytes(10))).status).toBe(204)
      expect(await store.head(key)).toEqual({ bytes: 10, contentType: 'image/gif' })
    })

    it('refuses maxBytes + 1, an empty file, another Content-Type, a missing or changed tagging field and another key, and leaves no object', async () => {
      const key = mediaKey('up-bad')
      const target = await store.presignUpload({ key, mime: 'image/webp', maxBytes: 10 })
      for (const [label, res] of [
        ['too big', await h.post(target, bytes(11))],
        ['empty', await h.post(target, bytes(0))],
        ['other type', await h.post(target, bytes(10), { 'Content-Type': 'image/png' })],
        ['no type', await h.post(target, bytes(10), { 'Content-Type': null })],
        ['no tagging', await h.post(target, bytes(10), { tagging: null })],
        ['attached tag', await h.post(target, bytes(10), { tagging: '<Tagging><TagSet><Tag><Key>state</Key><Value>attached</Value></Tag></TagSet></Tagging>' })],
        ['other key', await h.post(target, bytes(10), { key: h.fullKey(mediaKey('elsewhere')) })],
        ['no key', await h.post(target, bytes(10), { key: null })],
      ] as const) {
        expect(res.status, label).toBeGreaterThanOrEqual(400)
        expect(res.status, label).toBeLessThan(500)
      }
      expect(await store.head(key)).toBeNull()
      expect(await store.head(mediaKey('elsewhere'))).toBeNull()
    })

    it('presignUpload refuses a key that is not media/<id> or thumbs/<id>', async () => {
      for (const key of ['media/', 'media/a/b', 'media/${filename}', 'other/x', '../media/x', 'media/x y']) {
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

    it('put, read, readHead and head round-trip an object, and a missing one is null or empty', async () => {
      const key = mediaKey('rw')
      const body = Uint8Array.from({ length: 100 }, (_, i) => i)
      await store.put(key, body, 'image/gif', 'attached')
      expect(await store.head(key)).toEqual({ bytes: 100, contentType: 'image/gif' })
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
