import { describe, expect, it } from 'vitest'
import { DataError, type DataErrorCode } from './domain/errors.ts'
import { API_ERROR_CODES, apiErrorSchema, dataErrorToHttp, httpToDataError } from './http.ts'

const UNIQUE: DataErrorCode[] = ['not_found', 'forbidden', 'invalid', 'conflict', 'unauthenticated', 'rate_limited']
const COLLAPSED: DataErrorCode[] = ['quota', 'offline', 'server']

describe('dataErrorToHttp', () => {
  it.each([
    ['not_found', 404, 'not_found'],
    ['forbidden', 403, 'forbidden'],
    ['invalid', 400, 'invalid_input'],
    ['conflict', 409, 'conflict'],
    ['unauthenticated', 401, 'unauthenticated'],
    ['rate_limited', 429, 'rate_limited'],
    ['quota', 500, 'server_error'],
    ['offline', 500, 'server_error'],
    ['server', 500, 'server_error'],
  ] as const)('%s -> %i %s', (code, status, apiCode) => {
    expect(dataErrorToHttp(code)).toEqual({ status, code: apiCode })
  })
})

describe('httpToDataError', () => {
  const body = (code: string, reason?: string) => ({ error: { code, message: 'm', ...(reason ? { reason } : {}) } })

  it.each(UNIQUE)('round-trips %s', (code) => {
    const { status, code: apiCode } = dataErrorToHttp(code)
    const error = httpToDataError(status, body(apiCode))
    expect(error).toBeInstanceOf(DataError)
    expect(error.code).toBe(code)
  })

  it.each(COLLAPSED)('maps %s (a 500) back to server', (code) => {
    const { status, code: apiCode } = dataErrorToHttp(code)
    expect(httpToDataError(status, body(apiCode)).code).toBe('server')
  })

  it('keeps the reason and message', () => {
    const error = httpToDataError(403, body('forbidden', 'bad_invite'))
    expect(error.code).toBe('forbidden')
    expect(error.reason).toBe('bad_invite')
    expect(httpToDataError(403, body('forbidden', 'blocked'))).toMatchObject({ code: 'forbidden', reason: 'blocked' })
    expect(error.message).toBe('m')
  })

  it('treats bad_origin as forbidden with reason bad_origin', () => {
    const error = httpToDataError(403, body('bad_origin'))
    expect(error.code).toBe('forbidden')
    expect(error.reason).toBe('bad_origin')
  })

  it('maps every ApiErrorCode to some DataError', () => {
    for (const code of API_ERROR_CODES) expect(httpToDataError(500, body(code))).toBeInstanceOf(DataError)
  })

  it.each([
    [401, 'unauthenticated'],
    [404, 'not_found'],
    [429, 'rate_limited'],
    [502, 'server'],
  ] as const)('falls back to the status %i when the body is not an envelope', (status, code) => {
    expect(httpToDataError(status, '<html>').code).toBe(code)
    expect(httpToDataError(status, null).code).toBe(code)
  })
})

describe('apiErrorSchema', () => {
  it('accepts an envelope with and without a reason and rejects an unknown code', () => {
    expect(apiErrorSchema.safeParse({ error: { code: 'conflict', message: 'x' } }).success).toBe(true)
    expect(apiErrorSchema.safeParse({ error: { code: 'conflict', message: 'x', reason: 'timeout' } }).success).toBe(true)
    for (const reason of ['quota_exceeded', 'uploads_paused', 'media_invalid', 'not_friends', 'not_member', 'edit_window', 'group_full', 'already_member']) {
      expect(apiErrorSchema.safeParse({ error: { code: 'conflict', message: 'x', reason } }).success, reason).toBe(true)
    }
    expect(apiErrorSchema.safeParse({ error: { code: 'nope', message: 'x' } }).success).toBe(false)
  })
})
