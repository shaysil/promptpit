import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Mascot } from './Mascot'
import { PIT_FIXED_COLORS } from './mascotColors'

// SIGN-IN.md §5: Pit's colours come from the tokens, apart from the shapes that sit on Pit's own white.
const TOKEN_COLORS = [
  'var(--ink)',
  'var(--brand-text)',
  'var(--brand-line)',
  'var(--brand)',
  'var(--tint-mint)',
  'var(--on-tint)',
]
const FIXED_COLORS = ['#FFFFFF', '#212121', '#FADFD8', '#D9DEE3']

function paints(svg: Element): string[] {
  return [...svg.querySelectorAll('*')].flatMap((el) =>
    ['fill', 'stroke'].map((attr) => el.getAttribute(attr)).filter((v): v is string => v !== null),
  )
}

describe('Mascot (Pit)', () => {
  it('renders at the given width with the height of the 360 x 370 viewBox', () => {
    const { container } = render(<Mascot size={500} />)
    const svg = container.querySelector('svg')!
    expect(svg).toHaveAttribute('viewBox', '0 0 360 370')
    expect(svg).toHaveAttribute('width', '500')
    expect(Number(svg.getAttribute('height'))).toBeCloseTo((500 * 370) / 360, 2)
  })

  it('keeps the ratio at a small size', () => {
    const { container } = render(<Mascot size={150} />)
    const svg = container.querySelector('svg')!
    expect(svg).toHaveAttribute('width', '150')
    expect(Number(svg.getAttribute('height'))).toBeCloseTo((150 * 370) / 360, 2)
  })

  it('is decorative: aria-hidden, not focusable, with no title or role', () => {
    const { container } = render(<Mascot size={200} />)
    const svg = container.querySelector('svg')!
    expect(svg).toHaveAttribute('aria-hidden', 'true')
    expect(svg).toHaveAttribute('focusable', 'false')
    expect(svg).not.toHaveAttribute('role')
    expect(svg.querySelector('title')).toBeNull()
  })

  it('has no embedded content-credentials metadata', () => {
    const { container } = render(<Mascot size={200} extras />)
    expect(container.querySelector('metadata')).toBeNull()
    expect(container.innerHTML).not.toContain('c2pa')
  })

  it('wave-card is the default expression and the shared parts are always drawn', () => {
    const { container } = render(<Mascot size={200} />)
    expect(container.querySelector('svg')).toHaveAttribute('data-expression', 'wave-card')
    for (const part of ['shadow', 'body', 'feet', 'antenna', 'head', 'face', 'arms-behind', 'arms-front']) {
      expect(container.querySelector(`[data-pit="${part}"]`), part).not.toBeNull()
    }
  })

  it('shows the heart and play badges only with extras and at 200 px or wider', () => {
    const shown = (size: number, extras?: boolean) =>
      render(<Mascot size={size} extras={extras} />).container.querySelector('[data-pit="extras"]') !== null
    expect(shown(200, true)).toBe(true)
    expect(shown(500, true)).toBe(true)
    expect(shown(199, true)).toBe(false)
    expect(shown(150, true)).toBe(false)
    expect(shown(500, false)).toBe(false)
    expect(shown(500)).toBe(false)
  })

  it('the badges are a violet heart and a mint play badge', () => {
    const { container } = render(<Mascot size={360} extras />)
    const extras = container.querySelector('[data-pit="extras"]')!
    expect(paints(extras)).toEqual(expect.arrayContaining(['var(--brand)', 'var(--tint-mint)', 'var(--on-tint)']))
  })

  it('every fill and stroke is a listed token or a listed fixed colour, with and without extras', () => {
    for (const extras of [false, true]) {
      const { container } = render(<Mascot size={360} extras={extras} />)
      const svg = container.querySelector('svg')!
      const used = paints(svg).filter((v) => v !== 'none')
      expect(used.length).toBeGreaterThan(10)
      for (const value of used) {
        expect([...TOKEN_COLORS, ...FIXED_COLORS], value).toContain(value)
      }
      // No colour hides in a style attribute or a class.
      expect(svg.querySelectorAll('[style]')).toHaveLength(0)
    }
  })

  it('uses every token colour of SIGN-IN.md §5 and every fixed colour', () => {
    const { container } = render(<Mascot size={360} extras />)
    const used = new Set(paints(container.querySelector('svg')!))
    for (const color of [...TOKEN_COLORS, ...FIXED_COLORS]) expect(used.has(color), color).toBe(true)
  })

  it('the fixed colours live in src/design as named constants', () => {
    expect(Object.values(PIT_FIXED_COLORS).sort()).toEqual([...FIXED_COLORS].sort())
  })

  it('is never mirrored in right-to-left: forced LTR, no transform, no rtl: class', () => {
    const { container } = render(
      <div dir="rtl" lang="he">
        <Mascot size={360} extras />
      </div>,
    )
    const svg = container.querySelector('svg')!
    expect(svg).toHaveAttribute('direction', 'ltr')
    expect(svg).not.toHaveAttribute('transform')
    expect(svg.getAttribute('class') ?? '').not.toMatch(/rtl:|scale-x/)
    expect(svg.getAttribute('style') ?? '').not.toMatch(/scale|transform/)
    // The root group and the drawing carry only the shapes' own transforms (the card tilt, the heart): never scale(-1).
    for (const el of svg.querySelectorAll('[transform]')) {
      expect(el.getAttribute('transform')).not.toMatch(/scale\(\s*-/)
    }
  })

  it('has no animation', () => {
    const { container } = render(<Mascot size={360} extras />)
    expect(container.querySelector('animate, animateTransform, animateMotion, set')).toBeNull()
    expect(container.innerHTML).not.toMatch(/animation|transition/)
  })

  it('merges a className onto the svg', () => {
    const { container } = render(<Mascot size={200} className="shrink-0" />)
    expect(container.querySelector('svg')).toHaveClass('shrink-0')
  })
})
