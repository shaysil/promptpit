// Wire contract for the API's error envelope (PLAN M2.6, SPEC §8.5). Shared by api/ (which builds responses) and
// src/data (which turns them back into DataError). Relative imports with extensions: api/ is type-checked with nodenext.
import { z } from 'zod'
import { DataError, type DataErrorCode, type DataErrorReason } from './domain/errors.ts'

export const API_ERROR_CODES = [
  'rate_limited',
  'not_found',
  'upstream_error',
  'blocked_url',
  'invalid_input',
  'unauthenticated',
  'forbidden',
  'conflict',
  'bad_origin',
  'payload_too_large',
  'server_error',
] as const
export type ApiErrorCode = (typeof API_ERROR_CODES)[number]

const DATA_ERROR_REASONS = [
  'bad_credentials',
  'bad_invite',
  'email_taken',
  'weak_password',
  'blocked',
  'handle_taken',
  'bad_origin',
  'timeout',
  'quota_exceeded',
  'uploads_paused',
  'media_invalid',
  'upload_failed',
  'not_friends',
  'not_member',
  'edit_window',
  'group_full',
  'already_member',
  'own_listing',
  'not_listable',
  'listed',
  'template_only',
  'listing_rate',
  'post_changed',
] as const satisfies readonly DataErrorReason[]

// Compile-time check that the list above covers every DataErrorReason.
type MissingReason = Exclude<DataErrorReason, (typeof DATA_ERROR_REASONS)[number]>
const reasonsAreComplete: [MissingReason] extends [never] ? true : false = true
void reasonsAreComplete

export const apiErrorSchema = z.object({
  error: z.object({
    code: z.enum(API_ERROR_CODES),
    message: z.string(),
    reason: z.enum(DATA_ERROR_REASONS).optional(),
  }),
})
export type ApiErrorBody = z.infer<typeof apiErrorSchema>

/** The HTTP status and API code for a DataError code. Codes without a client-visible meaning become a 500. */
export function dataErrorToHttp(code: DataErrorCode): { status: number; code: ApiErrorCode } {
  switch (code) {
    case 'not_found':
      return { status: 404, code: 'not_found' }
    case 'forbidden':
      return { status: 403, code: 'forbidden' }
    case 'invalid':
      return { status: 400, code: 'invalid_input' }
    case 'conflict':
      return { status: 409, code: 'conflict' }
    case 'unauthenticated':
      return { status: 401, code: 'unauthenticated' }
    case 'rate_limited':
      return { status: 429, code: 'rate_limited' }
    default:
      return { status: 500, code: 'server_error' }
  }
}

const API_TO_DATA: Record<ApiErrorCode, DataErrorCode> = {
  not_found: 'not_found',
  forbidden: 'forbidden',
  invalid_input: 'invalid',
  conflict: 'conflict',
  unauthenticated: 'unauthenticated',
  rate_limited: 'rate_limited',
  bad_origin: 'forbidden',
  blocked_url: 'invalid',
  payload_too_large: 'invalid',
  upstream_error: 'server',
  server_error: 'server',
}

function codeFromStatus(status: number): DataErrorCode {
  if (status === 400 || status === 422) return 'invalid'
  if (status === 401) return 'unauthenticated'
  if (status === 403) return 'forbidden'
  if (status === 404) return 'not_found'
  if (status === 409) return 'conflict'
  if (status === 429) return 'rate_limited'
  return 'server'
}

/** The inverse of dataErrorToHttp. Keeps `reason`; an unreadable body falls back to the status. */
export function httpToDataError(status: number, body: unknown): DataError {
  const parsed = apiErrorSchema.safeParse(body)
  if (!parsed.success) return new DataError(codeFromStatus(status))
  const { code, message, reason } = parsed.data.error
  return new DataError(API_TO_DATA[code], message, reason ?? (code === 'bad_origin' ? 'bad_origin' : undefined))
}
