// The phone shell's numbers live in one place (src/index.css) so the tab bar, the page's bottom padding and the toasts
// cannot drift apart (SPEC §6.1, §7.4). The Community look has no floating New post button, so no button geometry.
import { describe, expect, it } from 'vitest'
import css from '@/index.css?raw'
import sonner from '@/components/ui/sonner.tsx?raw'

describe('phone shell geometry', () => {
  it('defines the tab bar height once and no floating-button geometry', () => {
    expect(css).toMatch(/--tabbar-h:\s*64px/)
    expect(css).not.toMatch(/--fab-/)
  })

  it('clears the tab bar plus the home indicator', () => {
    const clearance = /--phone-bottom-clearance:\s*calc\(([^;]+)\);/.exec(css)?.[1] ?? ''
    for (const part of ['--tabbar-h', 'env(safe-area-inset-bottom)']) expect(clearance, part).toContain(part)
  })

  it('lifts toasts above the tab bar on phones only', () => {
    expect(css).toMatch(/--toast-bottom:\s*calc\([^;]*--tabbar-h[^;]*env\(safe-area-inset-bottom\)\)/)
    expect(css).toMatch(/@media \(min-width: 640px\)\s*\{\s*:root\s*\{\s*--toast-bottom:\s*24px/)
    expect(sonner).toContain('var(--toast-bottom)')
    expect(sonner).toMatch(/mobileOffset=\{\{ bottom: "var\(--toast-bottom\)" \}\}/)
  })

  it('paints the page on --page, behind the cards', () => {
    expect(css).toMatch(/html\s*\{[^}]*background-color:\s*var\(--page\)/)
    expect(css).toMatch(/body\s*\{[^}]*background-color:\s*var\(--page\)/)
  })
})
