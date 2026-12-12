import { describe, expect, it } from 'vitest'
import { describeBlobStoreContract, buildUploadForm } from '../_lib/blob-store.contract.ts'
import { MEDIA_CACHE_CONTROL, mediaKey, uploadKey } from '../../shared/rules/media.ts'
import { MemoryBlobStore } from './memory-blob-store.ts'

describeBlobStoreContract('MemoryBlobStore', () => {
  const store = new MemoryBlobStore({ pageSize: 2 })
  return {
    store,
    post: (target, body, overrides) => store.post(target.url, buildUploadForm(target, body, overrides)),
    stateOf: async (key) => store.stateOf(key),
    cacheControlOf: async (key) => store.cacheControlOf(key),
    fullKey: (key) => key,
    tagAttempts: () => store.tagAttempts(),
  }
})

describe('MemoryBlobStore specifics', () => {
  it('refuses a POST to another URL, with no policy, with no file and after the policy expired', async () => {
    let now = new Date('2026-12-09T12:00:00Z')
    const store = new MemoryBlobStore({ now: () => now })
    const target = await store.presignUpload({ key: uploadKey('m1'), mime: 'image/webp', maxBytes: 10 })
    const body = new Uint8Array(5)
    expect((await store.post('https://elsewhere.test/', buildUploadForm(target, body))).status).toBe(404)
    expect((await store.post(target.url, buildUploadForm(target, body, { Policy: null }))).status).toBe(403)
    expect((await store.post(target.url, buildUploadForm(target, body, { 'Cache-Control': 'no-store' }))).status).toBe(403)
    const noFile = buildUploadForm(target, body)
    noFile.delete('file')
    expect((await store.post(target.url, noFile)).status).toBe(400)
    now = new Date(now.getTime() + 601_000)
    expect((await store.post(target.url, buildUploadForm(target, body))).status).toBe(403)
    expect(store.keys()).toEqual([])
    now = new Date(now.getTime() - 60_000)
    expect((await store.post(target.url, buildUploadForm(target, body))).status).toBe(204)
    expect(store.keys()).toEqual([uploadKey('m1')])
    expect(store.cacheControlOf(uploadKey('m1'))).toBe(MEDIA_CACHE_CONTROL)
  })

  it('keeps its own copy of the bytes', async () => {
    const store = new MemoryBlobStore()
    const body = new Uint8Array([1, 2, 3])
    await store.put(mediaKey('c'), body, 'image/webp', 'attached')
    body[0] = 9
    const first = (await store.read(mediaKey('c')))!
    first.body[1] = 9
    expect((await store.read(mediaKey('c')))!.body).toEqual(new Uint8Array([1, 2, 3]))
  })
})
