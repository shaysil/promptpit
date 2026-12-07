// Community look button variants (SPEC §7.4): each carries its token classes, and every size reaches a 44px hit area.
import { render } from '@testing-library/react'
import type { VariantProps } from 'class-variance-authority'
import { describe, expect, it } from 'vitest'
import { Button, buttonVariants } from './button'

type Variant = NonNullable<VariantProps<typeof buttonVariants>['variant']>

function classesOfProps(props: { variant?: Variant; size?: 'default' | 'sm' | 'lg' | 'icon' | 'icon-sm' }) {
  const { getByRole, unmount } = render(<Button {...props}>x</Button>)
  const classes = getByRole('button').className.split(/\s+/)
  unmount()
  return classes
}
const classesOf = (variant: Variant) => classesOfProps({ variant })

/** Classes that paint a fill: `bg-*` with no variant prefix (hover:bg-* is a state, not the resting fill). */
const fills = (classes: string[]) => classes.filter((c) => /^bg-/.test(c))

describe('Button variants', () => {
  it('every variant is a pill with a 1px border', () => {
    for (const variant of ['primary', 'secondary', 'text', 'destructive', 'ghost'] as const) {
      const classes = classesOf(variant)
      expect(classes, variant).toContain('rounded-pill')
      expect(classes, variant).toContain('border')
      expect(classes, variant).toContain('font-semibold')
      expect(classes, variant).toContain('text-button')
    }
  })
  it('primary: --brand (violet) fill with --brand-foreground text', () => {
    const classes = classesOf('primary')
    expect(classes).toContain('bg-brand')
    expect(classes).toContain('text-brand-foreground')
    expect(classes).not.toContain('bg-ink')
  })
  it('secondary: --bg fill, 1px violet border, --brand-text text', () => {
    const classes = classesOf('secondary')
    expect(classes).toContain('bg-bg')
    expect(classes).toContain('border-brand')
    expect(classes).toContain('text-brand-text')
    expect(classes).not.toContain('border-line-strong')
  })
  it('there is no accent variant any more: it merged into primary', () => {
    expect(buttonVariants({ variant: 'accent' as never })).not.toContain('bg-brand')
  })
  it('only primary uses the brand fill', () => {
    for (const variant of ['secondary', 'text', 'destructive', 'ghost'] as const) {
      expect(classesOf(variant), variant).not.toContain('bg-brand')
    }
  })
  it('text: --brand-text, no resting fill', () => {
    const classes = classesOf('text')
    expect(classes).toContain('text-brand-text')
    expect(fills(classes)).toEqual([])
  })
  it('destructive: --danger text on a --danger outline, and never a fill', () => {
    const classes = classesOf('destructive')
    expect(classes).toContain('text-danger')
    expect(classes).toContain('border-danger')
    expect(fills(classes)).toEqual([])
    expect(classes.filter((c) => /^(dark:)?bg-/.test(c))).toEqual([])
    expect(classes).not.toContain('bg-danger')
  })
  it('the old filled `danger` variant is gone', () => {
    expect(buttonVariants({ variant: 'danger' as never })).not.toContain('bg-danger')
  })
})

describe('Button sizes keep a 44px hit area', () => {
  it.each(['default', 'lg', 'icon'] as const)('%s is 44px or taller on its own', (size) => {
    const classes = classesOfProps({ size })
    expect(classes.find((c) => /^(h|size)-(11|12)$/.test(c)), size).toBeDefined()
    expect(classes).not.toContain('hit-area')
  })
  it.each(['sm', 'icon-sm'] as const)('%s is a 34px pill inside the shared hit-area utility', (size) => {
    const classes = classesOfProps({ size })
    expect(classes).toContain('hit-area')
    expect(classes).toContain('relative')
    expect(classes.some((c) => c === 'h-[34px]' || c === 'size-[34px]'), size).toBe(true)
  })
  it.each(['primary', 'secondary', 'text', 'destructive', 'ghost'] as const)(
    '%s at the compact size keeps the hit area',
    (variant) => {
      const classes = classesOfProps({ variant, size: 'sm' })
      expect(classes).toContain('hit-area')
    },
  )
})
