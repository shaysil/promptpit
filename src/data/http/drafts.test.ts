// Drafts keep the uploaded media ids, not the bytes (PLAN IM.14, IM-spec §1 Drafts); `restore` drops ids the server swept.
import { onlineManager, QueryClient } from '@tanstack/react-query'
import { HttpResponse } from 'msw'
import { http } from 'msw/http'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { ChatDraft } from '../repos'
import type { Draft } from '../types'
import { chatDraftKey, createDrafts, draftKey } from './drafts'
import { createHttpDataLayer } from './layer'
import { mediaExists } from './media-exists'
import { server } from './test-server'

const draft = (images?: Draft['images']): Draft => ({
  type: 'image',
  caption: 'hello',
  fields: {},
  ...(images ? { images } : {}),
  savedAt: '2026-01-01T00:00:00.000Z',
})

afterEach(() => localStorage.clear())

describe('draft images', () => {
  it('round-trips media ids with their descriptions, and an image draft type', async () => {
    const drafts = createDrafts({ exists: async () => true })
    const value = draft([{ mediaId: 'm1', alt: 'A chart' }, { mediaId: 'm2' }])
    await drafts.save('me', value)
    expect(await drafts.get('me')).toEqual(value)
  })

  it('reads a draft saved before images existed', async () => {
    localStorage.setItem(draftKey('me'), JSON.stringify({ type: 'text', caption: 'old', fields: {}, savedAt: 'x' }))
    expect(await createDrafts({ exists: async () => true }).get('me')).toMatchObject({ caption: 'old' })
  })

  it('refuses a draft with more than 4 images or a malformed one, as no draft', async () => {
    const images = ['a', 'b', 'c', 'd', 'e'].map((mediaId) => ({ mediaId }))
    localStorage.setItem(draftKey('me'), JSON.stringify(draft(images)))
    expect(await createDrafts({ exists: async () => true }).get('me')).toBeUndefined()
  })
})

describe('draft listing and code type (MK.8)', () => {
  const listing = { on: true, title: 'Debounce', category: 'code_snippets' as const, tags: ['react', 'hooks'], notes: 'Use it **twice**' }

  it('round-trips the listing fields and a code draft, with an unchosen category', async () => {
    const drafts = createDrafts({ exists: async () => true })
    const value: Draft = { type: 'code', caption: 'c', fields: { code: '\tconst a = 1\r\n', language: 'TypeScript' }, listing, savedAt: 'x' }
    await drafts.save('me', value)
    expect(await drafts.get('me')).toEqual(value)
    const blank: Draft = { ...value, listing: { ...listing, category: '', tags: [] } }
    await drafts.save('me', blank)
    expect(await drafts.get('me')).toEqual(blank)
  })

  it('reads a draft saved before the market as one with no listing', async () => {
    localStorage.setItem(draftKey('me'), JSON.stringify(draft()))
    expect((await createDrafts({ exists: async () => true }).get('me'))?.listing).toBeUndefined()
  })

  it('keeps the listing while restoring and sweeping images', async () => {
    const drafts = createDrafts({ exists: async (id) => id !== 'm2' })
    await drafts.save('me', { ...draft([{ mediaId: 'm1' }, { mediaId: 'm2' }]), listing })
    expect((await drafts.restore('me')).draft?.listing).toEqual(listing)
    expect((await drafts.get('me'))?.listing).toEqual(listing)
  })

  it('reads a listing with a category that is not one of the eight as no draft', async () => {
    localStorage.setItem(draftKey('me'), JSON.stringify({ ...draft(), listing: { ...listing, category: 'gadgets' } }))
    expect(await createDrafts({ exists: async () => true }).get('me')).toBeUndefined()
  })
})

describe('restore', () => {
  it('keeps every id the server still has and reports no expiry', async () => {
    const drafts = createDrafts({ exists: async () => true })
    await drafts.save('me', draft([{ mediaId: 'm1' }, { mediaId: 'm2' }]))
    expect(await drafts.restore('me')).toEqual({ draft: draft([{ mediaId: 'm1' }, { mediaId: 'm2' }]), expired: false })
  })

  it('drops a swept id, keeps the others in order with their alt text, reports expired and saves the cleaned draft', async () => {
    const exists = vi.fn(async (id: string) => id !== 'm2')
    const drafts = createDrafts({ exists })
    await drafts.save('me', draft([{ mediaId: 'm1', alt: 'one' }, { mediaId: 'm2' }, { mediaId: 'm3', alt: 'three' }]))
    const restored = await drafts.restore('me')
    expect(restored.expired).toBe(true)
    expect(restored.draft?.images).toEqual([{ mediaId: 'm1', alt: 'one' }, { mediaId: 'm3', alt: 'three' }])
    expect((await drafts.get('me'))?.images).toEqual([{ mediaId: 'm1', alt: 'one' }, { mediaId: 'm3', alt: 'three' }])
    expect((await drafts.restore('me')).expired).toBe(false) // told once
  })

  it('drops them all when all were swept, leaving an empty list', async () => {
    const drafts = createDrafts({ exists: async () => false })
    await drafts.save('me', draft([{ mediaId: 'm1' }]))
    const restored = await drafts.restore('me')
    expect(restored).toMatchObject({ expired: true, draft: { caption: 'hello', images: [] } })
  })

  it('keeps an id whose state cannot be learned', async () => {
    const drafts = createDrafts({ exists: async () => undefined })
    await drafts.save('me', draft([{ mediaId: 'm1' }]))
    expect(await drafts.restore('me')).toMatchObject({ expired: false, draft: { images: [{ mediaId: 'm1' }] } })
  })

  it('when the draft changed while the server was asked, the newer draft is kept and only the swept ids leave it', async () => {
    let drafts: ReturnType<typeof createDrafts>
    const exists = vi.fn(async (id: string) => {
      // The person keeps typing and adds an image while the check runs.
      if (id === 'm1') await drafts.save('me', { ...draft([{ mediaId: 'm1' }, { mediaId: 'm2' }, { mediaId: 'm3' }]), caption: 'newer', savedAt: '2026-02-02T00:00:00.000Z' })
      return id !== 'm1'
    })
    drafts = createDrafts({ exists })
    await drafts.save('me', draft([{ mediaId: 'm1' }, { mediaId: 'm2' }]))
    const restored = await drafts.restore('me')
    expect(restored).toMatchObject({ expired: true, draft: { caption: 'newer', images: [{ mediaId: 'm2' }, { mediaId: 'm3' }] } })
    expect(await drafts.get('me')).toMatchObject({ caption: 'newer', savedAt: '2026-02-02T00:00:00.000Z', images: [{ mediaId: 'm2' }, { mediaId: 'm3' }] })
  })

  it('when the draft was cleared while the server was asked, nothing is saved back', async () => {
    let drafts: ReturnType<typeof createDrafts>
    drafts = createDrafts({
      exists: async () => {
        await drafts.clear('me')
        return false
      },
    })
    await drafts.save('me', draft([{ mediaId: 'm1' }]))
    expect(await drafts.restore('me')).toEqual({ draft: undefined, expired: false })
    expect(await drafts.get('me')).toBeUndefined()
  })

  it('asks nothing for a draft with no images, and answers no draft when there is none', async () => {
    const exists = vi.fn(async () => true)
    const drafts = createDrafts({ exists })
    expect(await drafts.restore('me')).toEqual({ draft: undefined, expired: false })
    await drafts.save('me', draft())
    expect((await drafts.restore('me')).expired).toBe(false)
    expect(exists).not.toHaveBeenCalled()
  })
})

const chat = (body: string, extra: Partial<ChatDraft> = {}): ChatDraft => ({ body, savedAt: '2026-01-01T00:00:00.000Z', ...extra })

describe('chat drafts', () => {
  const drafts = () => createDrafts({ exists: async () => true })

  it('are kept per person and thread under pp.chatDraft.<userId>.<threadKey>', async () => {
    const d = drafts()
    await d.saveChat('me', 'c1', chat('one'))
    await d.saveChat('me', 'to:u2', chat('two'))
    await d.saveChat('u9', 'c1', chat('theirs'))
    expect(chatDraftKey('me', 'to:u2')).toBe('pp.chatDraft.me.to:u2')
    expect(localStorage.getItem('pp.chatDraft.me.c1')).not.toBeNull()
    expect(await d.getChat('me', 'c1')).toEqual(chat('one'))
    expect(await d.getChat('me', 'to:u2')).toEqual(chat('two'))
    expect(await d.getChat('u9', 'c1')).toEqual(chat('theirs'))
    expect(await d.getChat('me', 'c2')).toBeUndefined()
  })

  it('round-trip code with its label and uploaded image ids', async () => {
    const d = drafts()
    const value = chat('', { code: { text: 'let x = 1', label: 'js' }, images: [{ mediaId: 'm1' }, { mediaId: 'm2' }] })
    await d.saveChat('me', 'c1', value)
    expect(await d.getChat('me', 'c1')).toEqual(value)
  })

  it('clearing one thread leaves the others and the post draft', async () => {
    const d = drafts()
    await d.save('me', draft())
    await d.saveChat('me', 'c1', chat('one'))
    await d.saveChat('me', 'c2', chat('two'))
    await d.clearChat('me', 'c1')
    expect(await d.getChat('me', 'c1')).toBeUndefined()
    expect(await d.getChat('me', 'c2')).toEqual(chat('two'))
    expect(await d.get('me')).toEqual(draft())
  })

  it('saving one never changes the post draft, and the post draft never shows as a chat draft', async () => {
    const d = drafts()
    await d.save('me', draft())
    await d.saveChat('me', 'c1', chat('one'))
    expect(await d.get('me')).toEqual(draft())
    await d.clear('me')
    expect(await d.getChat('me', 'c1')).toEqual(chat('one'))
    localStorage.setItem(draftKey('me'), JSON.stringify(draft()))
    expect(await d.getChat('me', 'me')).toBeUndefined()
  })

  it('read as no draft when the stored text is damaged or has more than 4 images', async () => {
    const d = drafts()
    localStorage.setItem(chatDraftKey('me', 'c1'), '{not json')
    expect(await d.getChat('me', 'c1')).toBeUndefined()
    localStorage.setItem(chatDraftKey('me', 'c2'), JSON.stringify(chat('x', { images: ['a', 'b', 'c', 'd', 'e'].map((mediaId) => ({ mediaId })) })))
    expect(await d.getChat('me', 'c2')).toBeUndefined()
  })

  it('save refuses a draft that would read back as none (more than 4 images), with invalid, and stores nothing', async () => {
    const d = drafts()
    const images = ['a', 'b', 'c', 'd', 'e'].map((mediaId) => ({ mediaId }))
    await expect(d.saveChat('me', 'c1', chat('x', { images }))).rejects.toMatchObject({ code: 'invalid' })
    expect(localStorage.getItem(chatDraftKey('me', 'c1'))).toBeNull()
  })

  it('save rejects quota when the storage is full', async () => {
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    await expect(drafts().saveChat('me', 'c1', chat('x'))).rejects.toMatchObject({ code: 'quota' })
    full.mockRestore()
  })

  it('round-trip the size and type of each image, and still read a draft without them', async () => {
    const d = drafts()
    const value = chat('', { images: [{ mediaId: 'm1', width: 120, height: 90, mime: 'image/webp' }, { mediaId: 'm2' }] })
    await d.saveChat('me', 'c1', value)
    expect(await d.getChat('me', 'c1')).toEqual(value)
  })
})

describe('restoreChat', () => {
  const states: Record<string, boolean | undefined> = { alive: true, swept: false, unknown: undefined }
  const make = () => createDrafts({ exists: async (id) => states[id] })

  it('drops only the images the server no longer has, saves the cleaned draft and says expired once', async () => {
    const d = make()
    await d.saveChat('me', 'c1', chat('hi', { images: [{ mediaId: 'alive' }, { mediaId: 'swept' }, { mediaId: 'unknown' }] }))
    const restored = await d.restoreChat('me', 'c1')
    expect(restored.expired).toBe(true)
    expect(restored.draft?.images).toEqual([{ mediaId: 'alive' }, { mediaId: 'unknown' }])
    expect((await d.getChat('me', 'c1'))?.images).toEqual([{ mediaId: 'alive' }, { mediaId: 'unknown' }])
    expect((await d.restoreChat('me', 'c1')).expired).toBe(false)
  })

  it('leaves a draft with no images, or with images that all exist, as it is', async () => {
    const d = make()
    await d.saveChat('me', 'c1', chat('plain'))
    expect(await d.restoreChat('me', 'c1')).toEqual({ draft: chat('plain'), expired: false })
    await d.saveChat('me', 'c2', chat('', { images: [{ mediaId: 'alive' }] }))
    expect((await d.restoreChat('me', 'c2')).expired).toBe(false)
    expect(await d.restoreChat('me', 'none')).toEqual({ draft: undefined, expired: false })
  })

  it('a draft whose only image was swept loses its images key', async () => {
    const d = make()
    await d.saveChat('me', 'c1', chat('text', { images: [{ mediaId: 'swept' }] }))
    const restored = await d.restoreChat('me', 'c1')
    expect(restored).toMatchObject({ expired: true, draft: { body: 'text' } })
    expect(restored.draft).not.toHaveProperty('images')
  })
})

describe('restore against the server (mediaExists)', () => {
  beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
  afterAll(() => server.close())
  afterEach(() => {
    server.resetHandlers()
    onlineManager.setOnline(true)
  })

  it('a draft with 1 swept id: the 404 drops it and expired is true; the 302 and a 500 keep theirs', async () => {
    const answers: Record<string, () => Response> = {
      alive: () => new HttpResponse(null, { status: 302, headers: { Location: 'https://bucket.test/signed' } }),
      swept: () => HttpResponse.json({ error: { code: 'not_found', message: 'Image not found' } }, { status: 404 }),
      broken: () => new HttpResponse(null, { status: 500 }),
    }
    server.use(http.head('*/api/data/media/:id', ({ params }) => answers[String(params.id)]!()))
    const layer = createHttpDataLayer({ queryClient: new QueryClient(), demoEnabled: false })
    await layer.drafts.save('me', draft([{ mediaId: 'alive' }, { mediaId: 'swept' }, { mediaId: 'broken' }]))
    const restored = await layer.drafts.restore('me')
    expect(restored.expired).toBe(true)
    expect(restored.draft?.images).toEqual([{ mediaId: 'alive' }, { mediaId: 'broken' }])
  })

  it('mediaExists says nothing when the request fails', async () => {
    server.use(http.head('*/api/data/media/:id', () => HttpResponse.error()))
    expect(await mediaExists()('x')).toBeUndefined()
  })
})
