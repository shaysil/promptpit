import type { IncomingMessage } from 'node:http'
import { describe, expect, it } from 'vitest'
import { clientIp } from './client-ip.ts'

const req = (headers: Record<string, string | string[] | undefined>, remoteAddress?: string) =>
  ({ headers, socket: { remoteAddress } }) as unknown as IncomingMessage

describe('clientIp', () => {
  it('takes the rightmost X-Forwarded-For entry (the one the proxy appended)', () => {
    expect(clientIp(req({ 'x-forwarded-for': '9.9.9.9, 5.6.7.8' }, '10.0.0.1'))).toBe('5.6.7.8')
    expect(clientIp(req({ 'x-forwarded-for': '  2001:db8::1  ' }, '10.0.0.1'))).toBe('2001:db8::1')
  })

  it('ignores X-Real-IP and X-Vercel-Forwarded-For', () => {
    expect(clientIp(req({ 'x-real-ip': '1.2.3.4', 'x-vercel-forwarded-for': '6.6.6.6' }, '10.0.0.1'))).toBe('10.0.0.1')
  })

  it('falls back to the socket address when X-Forwarded-For is missing or its last entry is empty', () => {
    expect(clientIp(req({}, '10.0.0.1'))).toBe('10.0.0.1')
    expect(clientIp(req({ 'x-forwarded-for': '1.2.3.4, ' }, '10.0.0.1'))).toBe('10.0.0.1')
    expect(clientIp(req({ 'x-forwarded-for': '' }, '10.0.0.1'))).toBe('10.0.0.1')
  })

  it("is 'unknown' with neither", () => {
    expect(clientIp(req({}))).toBe('unknown')
  })
})
