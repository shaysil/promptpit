import { afterEach, describe, expect, it, vi } from 'vitest'
import { detectPlatform, isStandalone } from './platform'

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'
const IPAD_DESKTOP =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15'
const ANDROID =
  'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

describe('detectPlatform', () => {
  it('reads an iPhone Safari user agent as ios', () => {
    expect(detectPlatform(IPHONE, { maxTouchPoints: 5 })).toBe('ios')
  })
  it('reads an iPad that sends a desktop Mac user agent, with 5 touch points, as ios', () => {
    expect(detectPlatform(IPAD_DESKTOP, { maxTouchPoints: 5 })).toBe('ios')
  })
  it('keeps a real Mac (no touch screen) as desktop', () => {
    expect(detectPlatform(IPAD_DESKTOP, { maxTouchPoints: 0 })).toBe('desktop')
  })
  it('reads Android Chrome as android', () => {
    expect(detectPlatform(ANDROID, { maxTouchPoints: 5 })).toBe('android')
  })
  it('reads Windows Chrome as desktop', () => {
    expect(detectPlatform(WINDOWS, { maxTouchPoints: 0 })).toBe('desktop')
  })
})

describe('isStandalone', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    Reflect.deleteProperty(navigator, 'standalone')
  })
  const media = (matches: boolean) => vi.stubGlobal('matchMedia', () => ({ matches }))

  it('is true in display mode standalone', () => {
    media(true)
    expect(isStandalone()).toBe(true)
  })
  it('is true for iOS Safari navigator.standalone', () => {
    media(false)
    Object.defineProperty(navigator, 'standalone', { value: true, configurable: true })
    expect(isStandalone()).toBe(true)
  })
  it('is false in a browser tab', () => {
    media(false)
    expect(isStandalone()).toBe(false)
  })
})
