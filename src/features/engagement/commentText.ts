import { LIMITS } from '@shared/domain/limits.ts'
import { displayLength, type HandleOf } from '@shared/rules/mentions.ts'
import { DataError } from '@/data'

/** The counter shows from here (the limit is LIMITS.comment). */
export const COUNTER_FROM = 1800

/** Length in code points, a mention counted as its `@handle` (IM-spec §4), and whether it is over the limit (SPEC §6.4.1). */
export function commentLength(value: string, handleOf: HandleOf) {
  const length = displayLength(value, handleOf)
  return { length, tooLong: length > LIMITS.comment }
}

/** The message for a failed send or save; the typed text always stays. */
export function commentErrorKey(error: unknown) {
  const code = error instanceof DataError ? error.code : undefined
  if (code === 'rate_limited') return 'comments.rateLimited'
  return code === 'offline' ? 'auth.error.offline' : 'common.actionFailed'
}
