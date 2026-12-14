import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { Mascot } from './Mascot'

// The still expressions are a lazy chunk (SPEC §10.2). A chunk that cannot load (offline, an old file name after a deploy)
// leaves the empty box in place: Pit is decoration, and nothing throws into the route's error page.
vi.mock('./MascotStill', () => {
  throw new TypeError('Failed to fetch dynamically imported module: /assets/MascotStill.js')
})

describe('Mascot when its chunk does not load', () => {
  it('keeps the empty box of the same size and throws nothing', async () => {
    const { container } = render(<Mascot expression="error" size={170} className="probe" />)
    // Let the rejected import settle and the lazy component render its stand-in.
    await new Promise((resolve) => setTimeout(resolve, 50))
    const box = container.querySelector('svg.probe')!
    expect(box.getAttribute('data-expression')).toBe('error')
    expect(box.getAttribute('aria-hidden')).toBe('true')
    expect(box.getAttribute('width')).toBe('170')
    expect(container.querySelector('[data-pit="body"]')).toBeNull()
    expect(container.querySelectorAll('svg')).toHaveLength(1)
    expect(screen.queryByRole('img')).toBeNull()
  })
})
