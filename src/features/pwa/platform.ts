export type Platform = 'ios' | 'android' | 'desktop'

/**
 * The install family of this device (SPEC §6.13). iPadOS 13+ Safari sends a desktop Mac user agent, so a "Macintosh"
 * with more than one touch point is an iPad. A Mac has no touch screen, so it stays `desktop`.
 */
export function detectPlatform(ua: string, opts: { maxTouchPoints: number }): Platform {
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios'
  if (/Macintosh/i.test(ua) && opts.maxTouchPoints > 1) return 'ios'
  if (/Android/i.test(ua)) return 'android'
  return 'desktop'
}

/** The platform of the running browser. */
export function currentPlatform(): Platform {
  return detectPlatform(navigator.userAgent, { maxTouchPoints: navigator.maxTouchPoints ?? 0 })
}

/** True when the app runs as an installed app (display mode `standalone`, or iOS Safari's `navigator.standalone`). */
export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false
  const ios = (navigator as Navigator & { standalone?: boolean }).standalone === true
  return ios || (typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches)
}
