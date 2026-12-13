// Composer drafts, on this device only (SPEC §6.13). No session check on purpose: a draft must still save after the
// session has expired or while offline (Review focus 3).
import { z } from 'zod'
import { DataError } from '@shared/domain/errors.ts'
import { MEDIA_LIMITS } from '@shared/rules/media.ts'
import type { DraftsRepo } from '../repos'
import type { Draft } from '../types'

// Exported so tests name the stored entry without repeating the literal (src/architecture.test.ts keeps it under src/data/).
export const draftKey = (userId: string) => `pp.draft.${userId}`
const key = draftKey

// Browsers name a full storage differently; old Firefox and WebKit are recognised by name or legacy code.
const isQuota = (error: unknown) =>
  error instanceof DOMException &&
  (error.name === 'QuotaExceededError' ||
    error.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    error.code === 22 ||
    error.code === 1014)

const draft = z.object({
  type: z.enum(['text', 'video', 'link', 'prompt', 'image']),
  caption: z.string(),
  fields: z.record(z.string(), z.string()),
  // The uploaded media ids and their descriptions, never the bytes (IM-spec §1 Drafts). Drafts from before images have none.
  images: z
    .array(z.object({ mediaId: z.string().min(1), alt: z.string().optional() }))
    .max(MEDIA_LIMITS.maxImages)
    .optional(),
  savedAt: z.string(),
})

export function createDrafts(deps: {
  /** Whether the server still has this media id for the person: `undefined` when that cannot be told. */
  exists: (mediaId: string) => Promise<boolean | undefined>
}): DraftsRepo {
  async function get(userId: string): Promise<Draft | undefined> {
    try {
      const text = localStorage.getItem(key(userId))
      return text === null ? undefined : (draft.parse(JSON.parse(text)) as Draft)
    } catch {
      return undefined
    }
  }
  async function save(userId: string, value: Draft): Promise<void> {
    try {
      localStorage.setItem(key(userId), JSON.stringify(value))
    } catch (error) {
      throw new DataError(isQuota(error) ? 'quota' : 'server', 'The draft was not saved')
    }
  }
  return {
    get,
    save,
    async restore(userId) {
      const saved = await get(userId)
      if (!saved?.images?.length) return { draft: saved, expired: false }
      // Only a `not_found` drops an id: offline or a server error says nothing about the image.
      const states = await Promise.all(saved.images.map((image) => deps.exists(image.mediaId)))
      const swept = new Set(saved.images.filter((_, i) => states[i] === false).map((image) => image.mediaId))
      if (swept.size === 0) return { draft: saved, expired: false }
      // The person may have kept typing while the server answered: the draft as it is now loses the swept ids, nothing else.
      const current = await get(userId)
      if (!current) return { draft: undefined, expired: false }
      const images = (current.images ?? []).filter((image) => !swept.has(image.mediaId))
      if (images.length === (current.images ?? []).length) return { draft: current, expired: false }
      const cleaned: Draft = { ...current, images }
      await save(userId, cleaned).catch(() => undefined) // not saved: the next open finds them gone again
      return { draft: cleaned, expired: true }
    },
    async clear(userId) {
      try {
        localStorage.removeItem(key(userId))
      } catch {
        // Storage unavailable: there is nothing saved to remove.
      }
    },
  }
}
