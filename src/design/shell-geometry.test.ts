// The phone shell's numbers live in one place (src/index.css) so the tab bar, the floating New post button, the page's
// bottom padding and the toasts cannot drift apart (SPEC §6.1, §7.4).
import { describe, expect, it } from 'vitest'
import css from '@/index.css?raw'
import sonner from '@/components/ui/sonner.tsx?raw'

describe('phone shell geometry', () => {
  it('defines the tab bar, button, gap and inset once', () => {
    expect(css).toMatch(/--tabbar-h:\s*64px/)
    expect(css).toMatch(/--fab-size:\s*56px/)
    expect(css).toMatch(/--fab-gap:\s*4px/)
    expect(css).toMatch(/--fab-inset:\s*16px/)
  })

  it('clears the whole stack plus the home indicator', () => {
    const clearance = /--phone-bottom-clearance:\s*calc\(([^;]+)\);/.exec(css)?.[1] ?? ''
    for (const part of ['--tabbar-h', '--fab-gap', '--fab-size', '--fab-inset', 'env(safe-area-inset-bottom)']) {
      expect(clearance, part).toContain(part)
    }
  })

  it('lifts toasts above the button on phones only', () => {
    expect(css).toMatch(/--toast-bottom:\s*calc\([^;]*--fab-size[^;]*env\(safe-area-inset-bottom\)\)/)
    expect(css).toMatch(/@media \(min-width: 640px\)\s*\{\s*:root\s*\{\s*--toast-bottom:\s*24px/)
    expect(sonner).toContain('var(--toast-bottom)')
    expect(sonner).toMatch(/mobileOffset=\{\{ bottom: "var\(--toast-bottom\)" \}\}/)
  })
})
