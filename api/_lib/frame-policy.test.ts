// Frame policy (PLAN M6.2, SPEC §6.5.5, §8.5): may a page be shown in our live-app iframe? Only enforced headers count.
import { describe, expect, it } from 'vitest'
import { checkFramePolicy } from './frame-policy.ts'

const APP = 'https://app.test'
const h = (init: Record<string, string> = {}) => new Headers(init)

describe('checkFramePolicy', () => {
  it('allows a page without framing headers', () => {
    expect(checkFramePolicy(h(), APP)).toEqual({ embeddable: true })
  })

  it.each(['DENY', 'deny', 'SAMEORIGIN', ' SameOrigin '])('refuses X-Frame-Options %j', (value) => {
    expect(checkFramePolicy(h({ 'X-Frame-Options': value }), APP)).toEqual({ embeddable: false, reason: 'x-frame-options' })
  })

  it('ignores an obsolete or unknown X-Frame-Options value', () => {
    expect(checkFramePolicy(h({ 'X-Frame-Options': 'ALLOW-FROM https://app.test' }), APP).embeddable).toBe(true)
    expect(checkFramePolicy(h({ 'X-Frame-Options': 'ALLOWALL' }), APP).embeddable).toBe(true)
  })

  it('refuses several X-Frame-Options values when one of them forbids framing', () => {
    expect(checkFramePolicy(h({ 'X-Frame-Options': 'ALLOWALL, DENY' }), APP).embeddable).toBe(false)
  })

  it("refuses CSP frame-ancestors 'none'", () => {
    expect(checkFramePolicy(h({ 'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'" }), APP)).toEqual({
      embeddable: false,
      reason: 'csp-frame-ancestors',
    })
  })

  it('allows a frame-ancestors list that names the embedder, and refuses any other origin', () => {
    const headers = h({ 'Content-Security-Policy': 'frame-ancestors https://app.test' })
    expect(checkFramePolicy(headers, 'https://app.test')).toEqual({ embeddable: true })
    expect(checkFramePolicy(headers, 'https://other.test')).toEqual({ embeddable: false, reason: 'csp-frame-ancestors' })
    expect(checkFramePolicy(headers, 'http://app.test')).toEqual({ embeddable: false, reason: 'csp-frame-ancestors' })
    expect(checkFramePolicy(headers, 'https://app.test:8443')).toEqual({ embeddable: false, reason: 'csp-frame-ancestors' })
  })

  it('lets CSP frame-ancestors win over X-Frame-Options', () => {
    const headers = h({ 'Content-Security-Policy': 'frame-ancestors *', 'X-Frame-Options': 'DENY' })
    expect(checkFramePolicy(headers, APP)).toEqual({ embeddable: true })
  })

  it('falls back to X-Frame-Options when the CSP has no frame-ancestors', () => {
    const headers = h({ 'Content-Security-Policy': "default-src 'self'", 'X-Frame-Options': 'SAMEORIGIN' })
    expect(checkFramePolicy(headers, APP)).toEqual({ embeddable: false, reason: 'x-frame-options' })
  })

  it('ignores a Report-Only CSP', () => {
    expect(checkFramePolicy(h({ 'Content-Security-Policy-Report-Only': "frame-ancestors 'none'" }), APP)).toEqual({ embeddable: true })
  })

  it('matches wildcard hosts, schemes and ports', () => {
    const allows = (policy: string, origin = APP) =>
      checkFramePolicy(h({ 'Content-Security-Policy': `frame-ancestors ${policy}` }), origin).embeddable
    expect(allows('https://*.app.test')).toBe(false) // the wildcard needs a subdomain
    expect(allows('https://*.app.test', 'https://x.app.test')).toBe(true)
    expect(allows('https://*.test')).toBe(true)
    expect(allows('*.app.test', 'https://x.app.test')).toBe(true)
    expect(allows('https:')).toBe(true)
    expect(allows('http:')).toBe(true) // http: also matches https
    expect(allows('https:', 'http://app.test')).toBe(false)
    expect(allows('app.test')).toBe(true)
    expect(allows('APP.TEST')).toBe(true)
    expect(allows('https://app.test:443')).toBe(true)
    expect(allows('https://app.test:*', 'https://app.test:8443')).toBe(true)
    expect(allows('https://app.test/')).toBe(true)
    expect(allows('https://app.test/embed')).toBe(false)
    expect(allows("'self'")).toBe(false)
    expect(allows("'self'", 'https://site.test')).toBe(false)
    expect(allows('')).toBe(false) // an empty list matches nothing
    expect(allows("'none' https://app.test")).toBe(true) // 'none' with other sources is ignored
  })

  it("matches 'self' and a scheme-less host against the framed site's origin", () => {
    const headers = h({ 'Content-Security-Policy': "frame-ancestors 'self'" })
    expect(checkFramePolicy(headers, APP, 'https://app.test')).toEqual({ embeddable: true })
    expect(checkFramePolicy(headers, APP, 'https://site.test')).toEqual({ embeddable: false, reason: 'csp-frame-ancestors' })
    const hostOnly = h({ 'Content-Security-Policy': 'frame-ancestors app.test' })
    // A scheme-less source takes the framed site's scheme: an https site does not allow an http embedder.
    expect(checkFramePolicy(hostOnly, 'http://app.test', 'https://site.test').embeddable).toBe(false)
    expect(checkFramePolicy(hostOnly, 'https://app.test', 'http://site.test').embeddable).toBe(true)
  })

  it('needs every enforced policy to allow the embedder', () => {
    const one = h({ 'Content-Security-Policy': "frame-ancestors *, frame-ancestors 'none'" })
    expect(checkFramePolicy(one, APP).embeddable).toBe(false)
    const two = new Headers()
    two.append('Content-Security-Policy', 'frame-ancestors https://app.test')
    two.append('Content-Security-Policy', "script-src 'self'")
    expect(checkFramePolicy(two, APP).embeddable).toBe(true)
  })

  it('uses the first frame-ancestors directive of a policy and reads directive names in any case', () => {
    const headers = h({ 'Content-Security-Policy': "FRAME-ANCESTORS https://app.test; frame-ancestors 'none'" })
    expect(checkFramePolicy(headers, APP).embeddable).toBe(true)
  })
})
