import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { LogoMark } from './LogoMark'

// Ring P (docs/design/icons/README.md): the P takes the text colour, the dot the violet accent; it never mirrors.
describe('LogoMark', () => {
  it('draws the P in currentColor and the dot from the --brand-text token, with no hex colours', () => {
    const { container } = render(<LogoMark />)
    const svg = container.querySelector('svg') as SVGSVGElement
    expect(svg.getAttribute('viewBox')).toBe('0 0 96 96')
    const stem = svg.querySelector('path') as SVGPathElement
    const [ring, dot] = Array.from(svg.querySelectorAll('circle'))
    expect(stem.getAttribute('fill')).toBe('currentColor')
    expect(ring.getAttribute('stroke')).toBe('currentColor')
    expect(ring.getAttribute('fill')).toBe('none')
    expect(dot.getAttribute('class')).toContain('fill-brand-text')
    expect(container.innerHTML).not.toMatch(/#[0-9a-f]{3,8}\b/i)
  })

  it('is decorative: hidden from assistive technology, no title of its own', () => {
    const { container } = render(<LogoMark />)
    const svg = container.querySelector('svg') as SVGSVGElement
    expect(svg.getAttribute('aria-hidden')).toBe('true')
    expect(svg.getAttribute('focusable')).toBe('false')
    expect(svg.querySelector('title')).toBeNull()
  })

  it('stays left-to-right inside a Hebrew page (the logo never mirrors)', () => {
    document.documentElement.dir = 'rtl'
    try {
      const { container } = render(<LogoMark />)
      const svg = container.querySelector('svg') as SVGSVGElement
      expect(svg.getAttribute('direction')).toBe('ltr')
      expect(svg.getAttribute('class') ?? '').not.toMatch(/rtl:/)
    } finally {
      document.documentElement.dir = 'ltr'
    }
  })

  it('accepts a size class', () => {
    const { container } = render(<LogoMark className="size-7" />)
    expect(container.querySelector('svg')?.getAttribute('class')).toContain('size-7')
  })
})
