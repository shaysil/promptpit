// Drafts keep the uploaded media ids, not the bytes (PLAN IM.14, IM-spec §1 Drafts); `restore` drops ids the server swept.
import { onlineManager, QueryClient } from '@tanstack/react-query'
import { HttpResponse } from 'msw'
import { http } from 'msw/http'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Draft } from '../types'
import { createDrafts, draftKey } from './drafts'
import { createHttpDataLayer } from './layer'
import { mediaExists } from './media'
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
