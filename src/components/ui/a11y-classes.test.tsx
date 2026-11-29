// Guards for the visual accessibility fixes (§10.1, §10.2) that jsdom cannot measure: the
// class lists carry the hit areas, indicators and token colours, so a regression shows here.
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { InputGroupButton } from './input-group'
import scrollAreaSource from './scroll-area.tsx?raw'
import { Switch } from './switch'
import { toggleVariants } from './toggle'
import { Command, CommandInput, CommandItem } from './command'

describe('hit areas reach 44px', () => {
  it('Toggle sm grows with an ::after of 6px per side (32 + 12 = 44)', () => {
    expect(toggleVariants({ size: 'sm' })).toContain('after:-inset-1.5')
  })
  it.each([
    ['xs', 'after:-inset-2.5'],
    ['icon-xs', 'after:-inset-2.5'],
    ['icon-sm', 'after:-inset-1.5'],
  ] as const)('InputGroupButton %s has an ::after hit area', (size, inset) => {
    const { getByRole } = render(<InputGroupButton size={size}>x</InputGroupButton>)
    const cls = getByRole('button').className
    expect(cls).toContain(inset)
    expect(cls).toContain('after:absolute')
  })
})

describe('token colours', () => {
  it('Switch has no bg-muted and distinguishes unchecked from checked', () => {
    const { container } = render(<Switch />)
    const cls = container.querySelector('[data-slot=switch]')!.className
    expect(cls).not.toContain('bg-muted')
    expect(cls).toContain('data-unchecked:bg-line')
    expect(cls).toContain('data-unchecked:border-muted')
    expect(container.querySelector('[data-slot=switch-thumb]')!.className).toContain('data-unchecked:bg-muted')
  })
  it('ScrollArea thumb uses bg-line', () => {
    // The thumb only mounts when content overflows, which jsdom cannot produce: check the source.
    expect(scrollAreaSource).toContain('rounded-pill bg-line')
    expect(scrollAreaSource).not.toContain('bg-muted')
  })
})

describe('focus and highlight indicators', () => {
  it('command items show an outline when selected', () => {
    const { getByRole } = render(
      <Command>
        <CommandItem value="a">A</CommandItem>
      </Command>,
    )
    const cls = getByRole('option').className
    expect(cls).toContain('data-selected:outline-2')
    expect(cls).toContain('data-selected:outline-focus')
  })
  it('the command input group draws the focus ring for the cmdk input', () => {
    const { container } = render(
      <Command>
        <CommandInput />
      </Command>,
    )
    const cls = container.querySelector('[data-slot=input-group]')!.className
    expect(cls).toContain('has-[[data-slot=command-input]:focus-visible]:outline-2')
    expect(cls).toContain('has-[[data-slot=command-input]:focus-visible]:outline-focus')
  })
})
