// Composer drafts, on this device only (SPEC §6.13). No session check on purpose: a draft must still save after the
// session has expired or while offline (Review focus 3).
import { z } from 'zod'
import { DataError } from '@shared/domain/errors.ts'
import type { DraftsRepo } from '../repos'

const key = (userId: string) => `pp.draft.${userId}`

const draft = z.object({
  type: z.enum(['text', 'video', 'link', 'prompt']),
  caption: z.string(),
  fields: z.record(z.string(), z.string()),
  savedAt: z.string(),
})

export function createDrafts(): DraftsRepo {
  return {
    async get(userId) {
      try {
        const text = localStorage.getItem(key(userId))
        return text === null ? undefined : draft.parse(JSON.parse(text))
      } catch {
        return undefined
      }
    },
    async save(userId, value) {
      try {
        localStorage.setItem(key(userId), JSON.stringify(value))
      } catch (error) {
        const quota = error instanceof DOMException && error.name === 'QuotaExceededError'
        throw new DataError(quota ? 'quota' : 'server', 'The draft was not saved')
      }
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
