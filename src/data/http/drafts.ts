// Composer drafts, on this device only (SPEC §6.13). No session check on purpose: a draft must still save after the
// session has expired or while offline (Review focus 3).
import { z } from 'zod'
import { DataError } from '@shared/domain/errors.ts'
import { MEDIA_LIMITS } from '@shared/rules/media.ts'
import { CHAT_LIMITS } from '@shared/rules/chat.ts'
import { LISTING_CATEGORIES } from '@shared/rules/market.ts'
import type { ChatDraft, DraftsRepo } from '../repos'
import type { Draft } from '../types'

// Exported so tests name the stored entry without repeating the literal (src/architecture.test.ts keeps it under src/data/).
export const draftKey = (userId: string) => `pp.draft.${userId}`
const key = draftKey
/** One entry per person and thread: the thread key is a conversation id or `to:<userId>`. */
export const chatDraftKey = (userId: string, threadKey: string) => `pp.chatDraft.${userId}.${threadKey}`

// Browsers name a full storage differently; old Firefox and WebKit are recognised by name or legacy code.
const isQuota = (error: unknown) =>
  error instanceof DOMException &&
  (error.name === 'QuotaExceededError' ||
    error.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    error.code === 22 ||
    error.code === 1014)

const draft = z.object({
  type: z.enum(['text', 'video', 'link', 'prompt', 'code', 'image']),
  caption: z.string(),
  fields: z.record(z.string(), z.string()),
  // The uploaded media ids and their descriptions, never the bytes (IM-spec §1 Drafts). Drafts from before images have none.
  images: z
    .array(z.object({ mediaId: z.string().min(1), alt: z.string().optional() }))
    .max(MEDIA_LIMITS.maxImages)
    .optional(),
  // The composer's listing fields (MK-spec §2): the category may be unchosen, the tags are not yet normalised.
  listing: z
    .object({
      on: z.boolean(),
      title: z.string(),
      category: z.enum([...LISTING_CATEGORIES, '']),
      tags: z.array(z.string()),
      notes: z.string(),
    })
    .optional(),
  savedAt: z.string(),
})

const chatDraft = z.object({
  body: z.string(),
  code: z.object({ text: z.string(), label: z.string().optional() }).optional(),
  images: z
    .array(
      z.object({
        mediaId: z.string().min(1),
        width: z.number().int().positive().optional(),
        height: z.number().int().positive().optional(),
        mime: z.enum(['image/webp', 'image/gif']).optional(),
      }),
    )
    .max(CHAT_LIMITS.imagesMax)
    .optional(),
  savedAt: z.string(),
})

export function createDrafts(deps: {
  /** Whether the server still has this media id for the person: `undefined` when that cannot be told. */
  exists: (mediaId: string) => Promise<boolean | undefined>
}): DraftsRepo {
  async function readChat(userId: string, threadKey: string): Promise<ChatDraft | undefined> {
    try {
      const text = localStorage.getItem(chatDraftKey(userId, threadKey))
      return text === null ? undefined : (chatDraft.parse(JSON.parse(text)) as ChatDraft)
    } catch {
      return undefined
    }
  }
  async function get(userId: string): Promise<Draft | undefined> {
    try {
      const text = localStorage.getItem(key(userId))
      return text === null ? undefined : (draft.parse(JSON.parse(text)) as Draft)
    } catch {
      return undefined
    }
  }
  async function write(storageKey: string, value: unknown): Promise<void> {
    try {
      localStorage.setItem(storageKey, JSON.stringify(value))
    } catch (error) {
      throw new DataError(isQuota(error) ? 'quota' : 'server', 'The draft was not saved')
    }
  }
  const save = (userId: string, value: Draft) => write(key(userId), value)
  async function forget(storageKey: string): Promise<void> {
    try {
      localStorage.removeItem(storageKey)
    } catch {
      // Storage unavailable: there is nothing saved to remove.
    }
  }
  return {
    get,
    save,
    getChat: readChat,
    async restoreChat(userId, threadKey) {
      const saved = await readChat(userId, threadKey)
      if (!saved?.images?.length) return { draft: saved, expired: false }
      // Only a `not_found` drops an id: offline or a server error says nothing about the image.
      const states = await Promise.all(saved.images.map((image) => deps.exists(image.mediaId)))
      const swept = new Set(saved.images.filter((_, i) => states[i] === false).map((image) => image.mediaId))
      if (swept.size === 0) return { draft: saved, expired: false }
      // The person may have kept typing while the server answered: the draft as it is now loses the swept ids, nothing else.
      const current = await readChat(userId, threadKey)
      if (!current) return { draft: undefined, expired: false }
      const images = (current.images ?? []).filter((image) => !swept.has(image.mediaId))
      if (images.length === (current.images ?? []).length) return { draft: current, expired: false }
      const { images: _dropped, ...rest } = current
      const cleaned: ChatDraft = { ...rest, ...(images.length > 0 ? { images } : {}) }
      await write(chatDraftKey(userId, threadKey), cleaned).catch(() => undefined) // not saved: the next open finds them gone again
      return { draft: cleaned, expired: true }
    },
    async saveChat(userId, threadKey, value) {
      // What is stored must be readable again: a draft that would read back as none is refused.
      if (!chatDraft.safeParse(value).success) throw new DataError('invalid', 'The draft is not valid')
      await write(chatDraftKey(userId, threadKey), value)
    },
    clearChat: (userId, threadKey) => forget(chatDraftKey(userId, threadKey)),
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
    clear: (userId) => forget(key(userId)),
  }
}
