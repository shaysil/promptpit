// What the GitHub and embed-check hooks share (PLAN M6.5, SPEC §6.5): the retry rule and one time unit. `useRepoInfo` (hooks.ts, the
// feed's repo card) and the lazy viewers' hooks (github-hooks.ts) both read it.
import type { ApiClientError } from './api-client'

export const MINUTE = 60_000

/**
 * Retries once, except for an answer: rate-limited (trying again makes it worse), missing, refused or signed out. A
 * network failure, an upstream error or a reply that does not fit is tried again.
 */
const proxyRetry = (failures: number, error: ApiClientError) =>
  failures < 1 && !['rate_limited', 'not_found', 'conflict', 'invalid_input', 'forbidden', 'unauthenticated', 'blocked_url'].includes(error.code)

export const PROXY = { retry: proxyRetry, refetchOnWindowFocus: false } as const
