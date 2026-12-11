import { describe, expect, it } from 'vitest'
import { securityHeaders } from './headers.ts'

describe('securityHeaders', () => {
  it('is exactly the SEC.3 set', () => {
    expect(securityHeaders()).toEqual({
      'Content-Security-Policy':
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data: blob:; media-src 'self' https: blob:; font-src 'self'; connect-src 'self'; frame-src https:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'X-Frame-Options': 'DENY',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    })
  })

  it('returns a fresh object each time', () => {
    const first = securityHeaders()
    first['X-Frame-Options'] = 'ALLOWALL'
    expect(securityHeaders()['X-Frame-Options']).toBe('DENY')
  })
})
