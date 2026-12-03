// Guards for the visual accessibility fixes (§10.1, §10.2) that jsdom cannot measure: the
// class lists carry the hit areas, indicators and token colours, so a regression shows here.
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { InputGroupButton } from './input-group'
import scrollAreaSource from './scroll-area.tsx?raw'
import { Switch } from './switch'
import { Toggle } from './toggle'
import { ToggleGroup, ToggleGroupItem } from './toggle-group'
import { Command, CommandInput, CommandItem } from './command'

describe('hit areas reach 44px', () => {
  it('Toggle sm grows with an ::after of 6px per side (32 + 12 = 44), not the default 4px', () => {
    const { getByRole } = render(<Toggle size="sm">x</Toggle>)
    const cls = getByRole('button').className
    expect(cls).toContain('after:-inset-1.5')
    expect(cls).not.toMatch(/after:-inset-1(\s|$)/)
  })
  it('ToggleGroupItem in a size="sm" group gets the same 6px ::after', () => {
    const { getByRole } = render(
      <ToggleGroup size="sm">
        <ToggleGroupItem value="a">x</ToggleGroupItem>
      </ToggleGroup>,
    )
    const cls = getByRole('button').className
    expect(cls).toContain('after:-inset-1.5')
    expect(cls).not.toMatch(/after:-inset-1(\s|$)/)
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

// Switch contrast and focus are measured in a real browser: tests/e2e/gallery-a11y.spec.ts.
describe('token colours', () => {
  it('Switch track is never bg-muted (muted is only allowed as a >=3:1 indicator, not a surface)', () => {
    const { container } = render(<Switch />)
    expect(container.querySelector('[data-slot=switch]')!.className).not.toContain('bg-muted')
  })
  it('ScrollArea never uses bg-muted', () => {
    // The thumb only mounts when content overflows, which jsdom cannot produce: check the source.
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
